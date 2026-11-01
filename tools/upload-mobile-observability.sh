#!/usr/bin/env bash
set -euo pipefail
umask 077

usage() {
  echo 'Usage: bash tools/upload-mobile-observability.sh [--check] <extracted-platform-artifact-directory>' >&2
}

upload_check=false
if [[ ${1:-} == --check ]]; then
  upload_check=true
  shift
fi
if [[ $# != 1 || ! -d $1 ]]; then
  usage
  exit 1
fi

upload_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
upload_host=${GLOUPS_GRAFANA_SSH_HOST:-gloups@srv1.gloups.app}
if [[ ! "$upload_host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._@-]*$ ]]; then
  echo 'GLOUPS_GRAFANA_SSH_HOST must be an SSH hostname or user@hostname.' >&2
  exit 1
fi

upload_ssh=(ssh -T -o 'ProxyCommand=cloudflared access ssh --hostname %h'
  -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15
  -o ServerAliveCountMax=2 "$upload_host")
upload_guest='sudo -n -H -u gloups-observability /usr/local/lima/2.2.1/bin/limactl shell gloups-observability sudo -n'
upload_local=$(mktemp -d "${TMPDIR:-/tmp}/gloups-mobile-symbols.XXXXXXXXXX")
upload_remote=

cleanup() {
  if [[ -n "$upload_remote" ]]; then
    # Only the random job created by this invocation can be removed.
    local suffix=${upload_remote##*.}
    "${upload_ssh[@]}" "$upload_guest /bin/sh -c 'docker rm -f gloups-symbols-$suffix-install gloups-symbols-$suffix-upload >/dev/null 2>&1 || true; rm -rf -- $upload_remote'" </dev/null || true
  fi
  rm -rf -- "$upload_local"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

python3 - "$1" "$upload_local/artifacts" <<'PY'
import json
import os
import pathlib
import re
import stat
import sys
import uuid
import zipfile

source = pathlib.Path(sys.argv[1]).resolve(strict=True)
destination = pathlib.Path(sys.argv[2])
limit = 512 * 1024 * 1024
manifest_path = source / 'manifest.json'
if manifest_path.is_symlink() or not manifest_path.is_file() or manifest_path.stat().st_size > 1024:
    raise SystemExit('Expected a regular release manifest of at most 1 KiB.')
manifest = json.loads(manifest_path.read_text())
if (set(manifest) != {'platform', 'release', 'schemaVersion'} or
        manifest['schemaVersion'] != 1 or isinstance(manifest['schemaVersion'], bool) or
        manifest['platform'] not in ('ios', 'android') or
        not isinstance(manifest['release'], str) or
        not re.fullmatch(r'[A-Za-z0-9_.+-]{1,64}', manifest['release'])):
    raise SystemExit('The release manifest is invalid.')

platform = manifest['platform']
bundle = 'main.jsbundle' if platform == 'ios' else 'index.android.bundle'
required = {'manifest.json', bundle, bundle + '.map'}
allowed = set(required)
if platform == 'android':
    required.add('native-debug-symbols.zip')
    allowed.update({'native-debug-symbols.zip', 'mapping.txt', 'sentry-debug-meta.properties'})

files = []
total = 0
expanded = 0
archive_entries = 0
for path in source.rglob('*'):
    relative = path.relative_to(source).as_posix()
    mode = path.lstat().st_mode
    if stat.S_ISLNK(mode) or not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
        raise SystemExit('Artifacts must contain only regular files and directories, without symlinks.')
    if (len(relative) > 512 or
            any(not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.+-]*', part) for part in path.relative_to(source).parts)):
        raise SystemExit('An artifact has an unsupported path.')
    if stat.S_ISDIR(mode):
        if platform != 'ios' or not (relative == 'native-symbols' or relative.startswith('native-symbols/')):
            raise SystemExit('Unexpected directory in the platform artifact root.')
        continue
    native = (platform == 'ios' and relative.startswith('native-symbols/') and
              (relative.split('/')[1].endswith('.dSYM') or
               (len(relative.split('/')) == 2 and relative.endswith('.dSYM.zip'))))
    if relative not in allowed and not native:
        raise SystemExit('Unexpected file in the platform artifact root.')
    total += path.stat().st_size
    if total > limit or len(files) >= 4096:
        raise SystemExit('Artifact input exceeds the 512 MiB or 4096-file limit.')
    if relative.endswith('.zip'):
        with zipfile.ZipFile(path) as archive:
            entries = archive.infolist()
            archive_entries += len(entries)
            expanded += sum(entry.file_size for entry in entries)
            if archive_entries > 4096 or expanded > 2 * 1024**3:
                raise SystemExit('Native symbol archive exceeds its expansion limit.')
            for entry in entries:
                parts = pathlib.PurePosixPath(entry.filename).parts
                if (not parts or parts[0] == '/' or '..' in parts or '\\' in entry.filename or
                        stat.S_ISLNK(entry.external_attr >> 16)):
                    raise SystemExit('Native symbol archive contains an unsafe path.')
    files.append((path, relative))

names = {relative for _, relative in files}
if not required.issubset(names) or (platform == 'ios' and not any(name.startswith('native-symbols/') for name in names)):
    raise SystemExit('The platform bundle, map or native symbol artifacts are incomplete.')
if ('mapping.txt' in names) != ('sentry-debug-meta.properties' in names):
    raise SystemExit('R8 mappings and their embedded UUID metadata must be supplied together.')
destination.mkdir(mode=0o700)
copied = 0
for path, relative in files:
    target = destination / relative
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'rb') as original, target.open('xb') as output:
        current = os.fstat(original.fileno())
        copied += current.st_size
        if not stat.S_ISREG(current.st_mode) or copied > limit:
            raise SystemExit('An artifact changed while being copied.')
        remaining = current.st_size
        while remaining:
            chunk = original.read(min(remaining, 1024 * 1024))
            if not chunk:
                raise SystemExit('An artifact changed while being copied.')
            output.write(chunk)
            remaining -= len(chunk)
        if original.read(1):
            raise SystemExit('An artifact changed while being copied.')
    target.chmod(0o600)
metadata = json.loads((destination / (bundle + '.map')).read_text())
debug_id = (metadata.get('debugId') or metadata.get('debug_id')) if isinstance(metadata, dict) else None
try:
    uuid.UUID(debug_id)
except (ValueError, TypeError, AttributeError):
    raise SystemExit('The source map has no valid debug ID.') from None
bundle_bytes = (destination / bundle).read_bytes()
if debug_id.encode() not in bundle_bytes or manifest['release'].encode() not in bundle_bytes:
    raise SystemExit('The bundle does not contain the map debug ID and manifest release; stage one immutable build before uploading.')
print('Validated ' + platform + ' artifacts for release ' + manifest['release'] + '.')
PY

if [[ $upload_check == true ]]; then
  echo 'Local validation passed. No SSH connection or upload was attempted.'
  exit 0
fi
for dependency in node ssh cloudflared tar; do
  if ! command -v "$dependency" >/dev/null 2>&1; then
    echo "Artifact upload requires $dependency in PATH." >&2
    exit 1
  fi
done

upload_uploader=$(node -p 'require.resolve("@gloups/mobile-observability/upload-artifacts", { paths: [process.argv[1]] })' "$upload_root/apps/mobile")
cp "$upload_uploader" "$upload_local/uploader.ts"
mkdir "$upload_local/toolchain" "$upload_local/node_modules" "$upload_local/scratch"
cat > "$upload_local/package.json" <<'JSON'
{"private":true,"type":"module"}
JSON
cat > "$upload_local/sentry-cli.cjs" <<'JS'
require('./node_modules/@sentry/cli/bin/sentry-cli');
JS
cat > "$upload_local/upload.mjs" <<'JS'
import { readFileSync } from 'node:fs';
process.env.SENTRY_AUTH_TOKEN = readFileSync('/run/secrets/mobile-symbol-upload-token', 'utf8').trim();
if (!process.env.SENTRY_AUTH_TOKEN) throw new Error('The server upload credential is empty.');
process.argv[2] = '/job/artifacts';
await import('./uploader.ts');
JS

upload_remote=$("${upload_ssh[@]}" "$upload_guest mktemp -d /var/tmp/gloups-mobile-symbols.XXXXXXXXXX")
if [[ ! "$upload_remote" =~ ^/var/tmp/gloups-mobile-symbols\.[a-zA-Z0-9]{10}$ ]]; then
  upload_remote=
  echo 'The server did not return a valid isolated job directory.' >&2
  exit 1
fi
COPYFILE_DISABLE=1 tar --no-xattrs --no-acls -C "$upload_local" -czf - . | "${upload_ssh[@]}" "$upload_guest tar --extract --gzip --file - --directory $upload_remote --no-same-owner"
"${upload_ssh[@]}" "$upload_guest /bin/bash -s -- $upload_remote" <<'SH'
set -euo pipefail
umask 077
job=$1
[[ $job =~ ^/var/tmp/gloups-mobile-symbols\.[a-zA-Z0-9]{10}$ ]]
suffix=${job##*.}
image='node:26.12.1-bookworm-slim@sha256:88e480776c6149ff1d098cd304f44bf18057fb5d284a3329b78162d29821e28c'
token=/etc/gloups-observability/bootstrap-output/mobile-symbol-upload-token
cleanup_job() {
  docker rm -f "gloups-symbols-$suffix-install" "gloups-symbols-$suffix-upload" >/dev/null 2>&1 || true
  rm -rf -- "$job"
}
trap cleanup_job EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Serialize processing on the 2 GiB telemetry guest; this file contains no data.
exec 9>/etc/gloups-observability/mobile-symbol-upload.lock
if ! flock -n 9; then
  echo 'Another mobile symbol upload is running. Retry after it completes.' >&2
  exit 1
fi

available=$(df -B1 --output=avail "$job" | awk 'NR == 2 { print $1 }')
if [[ ! $available =~ ^[0-9]+$ ]] || (( available < 4294967296 )); then
  echo 'Artifact upload requires at least 4 GiB of free guest disk for private job scratch and service headroom.' >&2
  exit 1
fi

# Expand once onto private disk. Native inputs are read-only in the upload container.
python3 - "$job" <<'PY'
import json, pathlib, re, shutil, stat, sys, zipfile
job = pathlib.Path(sys.argv[1])
artifacts = job / 'artifacts'
native = job / 'scratch/native-input'
native.mkdir(mode=0o700)
platform = json.loads((artifacts / 'manifest.json').read_text())['platform']
sources = [artifacts / 'native-debug-symbols.zip'] if platform == 'android' else list((artifacts / 'native-symbols').rglob('*'))
expanded = 0
count = 0
for index, source in enumerate(sources):
    if source.is_dir():
        continue
    if source.is_symlink() or not source.is_file():
        raise SystemExit('Invalid native artifact input.')
    if source.suffix == '.zip':
        with zipfile.ZipFile(source) as archive:
            for entry in archive.infolist():
                relative = pathlib.PurePosixPath(entry.filename)
                if (relative.is_absolute() or '..' in relative.parts or '\\' in entry.filename or
                        stat.S_ISLNK(entry.external_attr >> 16)):
                    raise SystemExit('Invalid native archive path.')
                if entry.is_dir():
                    continue
                expanded += entry.file_size
                count += 1
                if expanded > 2 * 1024**3 or count > 4096:
                    raise SystemExit('Native archive expansion exceeds its limit.')
                target = native / str(index) / relative
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with archive.open(entry) as original, target.open('xb') as output:
                    shutil.copyfileobj(original, output, length=1024 * 1024)
                target.chmod(0o600)
    else:
        target = native / 'files' / source.relative_to(artifacts / 'native-symbols')
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        target.chmod(0o600)
mapping = artifacts / 'mapping.txt'
if mapping.exists():
    properties = (artifacts / 'sentry-debug-meta.properties').read_text()
    match = re.search(r'^io\.sentry\.ProguardUuids\s*=\s*([\da-f-]{36})\s*$', properties, re.M | re.I)
    if match is None:
        raise SystemExit('The ProGuard archive requires one embedded UUID.')
    with zipfile.ZipFile(job / 'scratch/proguard-upload.zip', 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(mapping, 'proguard/' + match.group(1).lower() + '.txt')
    if (job / 'scratch/proguard-upload.zip').stat().st_size > 32 * 1024**2:
        raise SystemExit('The private legacy ProGuard upload supports at most 32 MiB compressed.')
PY

# Install and verify the toolchain before any credential is available to it.
docker run --rm --name "gloups-symbols-$suffix-install" \
  --user 0:0 --read-only --cap-drop ALL --security-opt no-new-privileges \
  --ulimit core=0 \
  --memory 384m --memory-swap 384m --cpus 1 --pids-limit 128 \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m,mode=1777 \
  --mount "type=bind,src=$job/toolchain,dst=/toolchain" --workdir /toolchain \
  --env npm_config_cache=/tmp/npm --env npm_config_update_notifier=false \
  --env SENTRYCLI_NO_PROGRESS_BAR=1 \
  "$image" /bin/sh -eu -c '
    test "$(node --version)" = "v26.12.1"
    npm install --ignore-scripts --save-exact --package-lock=false --no-audit --no-fund --loglevel=error @sentry/cli@3.8.2 zod@4.6.7
    test "$(node -p '\''require("./node_modules/zod/package.json").version'\'')" = "4.6.7"
    test "$(node node_modules/@sentry/cli/bin/sentry-cli --version)" = "sentry-cli 3.8.2"
    node node_modules/@sentry/cli/bin/sentry-cli sourcemaps upload --help > /tmp/maps-help
    grep -q -- --debug-id-reference /tmp/maps-help
    grep -q -- --no-rewrite /tmp/maps-help
    grep -q -- --strict /tmp/maps-help
    grep -q -- --wait-for /tmp/maps-help
    node node_modules/@sentry/cli/bin/sentry-cli debug-files upload --help > /tmp/native-help
    grep -q -- --wait-for /tmp/native-help
    node node_modules/@sentry/cli/bin/sentry-cli upload-proguard --help > /tmp/proguard-help
    grep -q -- --write-properties /tmp/proguard-help
    grep -q -- --require-one /tmp/proguard-help
    grep -q -- --no-upload /tmp/proguard-help
    printf "synthetic mapping\n" > /tmp/mapping.txt
    node node_modules/@sentry/cli/bin/sentry-cli upload-proguard --uuid 11111111-1111-4111-8111-111111111111 --no-upload --write-properties /tmp/mapping.properties /tmp/mapping.txt
    grep -q -- io.sentry.ProguardUuids=11111111-1111-4111-8111-111111111111 /tmp/mapping.properties
  '
test -s "$token"
test "$(stat -c '%u:%a' "$token")" = '0:600'

# The token is read inside Node, never an SSH argument or Docker environment value.
docker run --rm --pull=never --name "gloups-symbols-$suffix-upload" \
  --user 0:0 --read-only --cap-drop ALL --security-opt no-new-privileges \
  --ulimit core=0 --ulimit fsize=2147483648:2147483648 \
  --memory 768m --memory-swap 768m --cpus 1 --pids-limit 128 \
  --network host --tmpfs /tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777 \
  --mount "type=bind,src=$job,dst=/job,readonly" \
  --mount "type=bind,src=$job/toolchain/node_modules,dst=/job/node_modules,readonly" \
  --mount "type=bind,src=$job/scratch,dst=/scratch" \
  --mount "type=bind,src=$job/scratch/native-input,dst=/scratch/native-input,readonly" \
  --mount "type=bind,src=$token,dst=/run/secrets/mobile-symbol-upload-token,readonly" \
  --workdir /job --env HOME=/tmp --env TMPDIR=/scratch \
  --env SENTRY_CLI_JS=/job/sentry-cli.cjs \
  --env SENTRY_NATIVE_INPUT_DIR=/scratch/native-input \
  --env SENTRY_PROGUARD_ARCHIVE=/scratch/proguard-upload.zip \
  --env SENTRY_URL=http://localhost:3180/ \
  --env SENTRY_ORG=gloups --env SENTRY_PROJECT=mobile \
  --env SENTRY_LOG_LEVEL=warn --env SENTRYCLI_NO_PROGRESS_BAR=1 \
  "$image" node upload.mjs
echo 'Private mobile artifact upload completed. The credential stayed on the server.'
SH
upload_remote=
