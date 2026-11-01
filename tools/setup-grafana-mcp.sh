#!/usr/bin/env bash
set -euo pipefail

# Send this same installer over the existing tunnel; credentials stay on srv1.
if [[ "${1:-}" != --server ]]; then
  for dependency in ssh cloudflared; do
    if ! command -v "$dependency" >/dev/null 2>&1; then
      echo "Grafana MCP setup requires $dependency in PATH." >&2
      exit 1
    fi
  done
  mcp_host=${GLOUPS_GRAFANA_SSH_HOST:-gloups@srv1.gloups.app}
  if [[ ! "$mcp_host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._@-]*$ ]]; then
    echo 'GLOUPS_GRAFANA_SSH_HOST must be an SSH hostname or user@hostname.' >&2
    exit 1
  fi
  exec ssh -T \
    -o 'ProxyCommand=cloudflared access ssh --hostname %h' \
    -o BatchMode=yes \
    -o ConnectTimeout=20 \
    "$mcp_host" 'sudo -n /bin/bash -s -- --server' < "$0"
fi

if [[ $(id -u) != 0 || $(uname -sm) != 'Darwin arm64' ]]; then
  echo 'The server installer requires root on the existing macOS ARM64 monitoring host.' >&2
  exit 1
fi
id gloups-monitoring >/dev/null
umask 077

mcp_version=2.1.1
mcp_archive_sha=37179539f9c6b65a27b8840540394af215fbe285f20be5569eae50bd33e7bc49
mcp_binary_sha=e9ff0c90ea28077a8ba3d056da6ddc6d00678997f538c99b087048c3194885cc
mcp_install_dir="/usr/local/gloups-monitoring/mcp-grafana/$mcp_version"
mcp_temp=$(mktemp -d)
trap 'rm -rf "$mcp_temp"' EXIT

install -d -o root -g wheel -m 0755 /usr/local/gloups-monitoring/mcp-grafana "$mcp_install_dir"
if [[ ! -f "$mcp_install_dir/mcp-grafana" ]] || \
  [[ $(shasum -a 256 "$mcp_install_dir/mcp-grafana" | awk '{print $1}') != "$mcp_binary_sha" ]]; then
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    --connect-timeout 20 --max-time 180 \
    "https://github.com/grafana/mcp-grafana/releases/download/v$mcp_version/mcp-grafana_Darwin_arm64.tar.gz" \
    --output "$mcp_temp/release.tar.gz"
  printf '%s  %s\n' "$mcp_archive_sha" "$mcp_temp/release.tar.gz" | shasum -a 256 --check --status
  tar -xzf "$mcp_temp/release.tar.gz" -C "$mcp_temp" mcp-grafana
  printf '%s  %s\n' "$mcp_binary_sha" "$mcp_temp/mcp-grafana" | shasum -a 256 --check --status
  install -o root -g wheel -m 0755 "$mcp_temp/mcp-grafana" "$mcp_install_dir/mcp-grafana"
fi

install -d -o root -g gloups-monitoring -m 0750 /etc/gloups/monitoring/mcp
python3 - <<'PY'
import base64
import configparser
import datetime
import json
import os
import pathlib
import pwd
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

base_url = 'http://127.0.0.1:3000'
account_name = 'gloups-health-mcp'
token_path = pathlib.Path('/etc/gloups/monitoring/mcp/service-account-token')
config = configparser.ConfigParser(interpolation=None)
config.read('/etc/gloups/monitoring/grafana.ini')
admin_user = config.get('security', 'admin_user', fallback='admin')
admin_password = pathlib.Path('/etc/gloups/monitoring/grafana-admin-password').read_text().strip()
admin_auth = 'Basic ' + base64.b64encode(f'{admin_user}:{admin_password}'.encode()).decode()


def request(path, auth, payload=None, method=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(
        base_url + path, data=data, method=method,
        headers={'Authorization': auth, 'Content-Type': 'application/json'},
    )
    with urllib.request.urlopen(req, timeout=20) as response:
        return json.load(response)


def provision():
    query = urllib.parse.urlencode({'query': account_name, 'perpage': 100, 'page': 1})
    accounts = request('/api/serviceaccounts/search?' + query, admin_auth)['serviceAccounts']
    matches = [account for account in accounts if account['name'] == account_name]
    if len(matches) > 1:
        raise RuntimeError('Multiple Grafana MCP service accounts matched; resolve them before continuing.')
    if matches:
        account = matches[0]
        if account['role'] != 'Viewer' or account.get('isDisabled'):
            raise RuntimeError('The existing gloups-health-mcp service account must be an enabled Viewer.')
    else:
        account = request('/api/serviceaccounts', admin_auth, {'name': account_name, 'role': 'Viewer'})

    token = token_path.read_text().strip() if token_path.exists() else None
    if token:
        try:
            request('/api/datasources', 'Bearer ' + token)
        except urllib.error.HTTPError as error:
            if error.code != 401:
                raise
            token = None
    if not token:
        timestamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
        created = request(
            f"/api/serviceaccounts/{account['id']}/tokens", admin_auth,
            {'name': 'ssh-mcp-' + timestamp, 'secondsToLive': 0},
        )
        token = created['key']
        descriptor, temporary_name = tempfile.mkstemp(dir=token_path.parent, prefix='service-account-token-')
        temporary_path = pathlib.Path(temporary_name)
        try:
            with os.fdopen(descriptor, 'w') as output:
                output.write(token + '\n')
            os.replace(temporary_path, token_path)
        finally:
            temporary_path.unlink(missing_ok=True)

    owner = pwd.getpwnam('gloups-monitoring')
    os.chown(token_path, owner.pw_uid, owner.pw_gid)
    os.chmod(token_path, 0o600)
    permissions = request('/api/access-control/user/permissions', 'Bearer ' + token)
    for action in ('dashboards:read', 'datasources:read', 'datasources:query'):
        if action not in permissions:
            raise RuntimeError('The MCP Viewer token is missing permission: ' + action)
    for action in permissions:
        if action.endswith((':write', ':create', ':delete')):
            raise RuntimeError('The MCP token unexpectedly has a write permission: ' + action)
    datasources = request('/api/datasources', 'Bearer ' + token)
    print('Grafana MCP Viewer account ready; datasource types: ' + ', '.join(sorted({d['type'] for d in datasources})))


try:
    provision()
except urllib.error.HTTPError as error:
    sys.exit(f'Grafana MCP provisioning failed: Grafana returned HTTP {error.code}. Check server-side admin credentials and service-account permissions.')
except (OSError, RuntimeError, urllib.error.URLError) as error:
    sys.exit(f'Grafana MCP provisioning failed: {error}')
PY

# Ignore caller arguments and start an unprivileged process for each SSH session.
cat > "$mcp_temp/launcher" <<'LAUNCHER'
#!/bin/sh
set -eu
export GRAFANA_URL=http://127.0.0.1:3000
export GRAFANA_SERVICE_ACCOUNT_TOKEN_FILE=/etc/gloups/monitoring/mcp/service-account-token
exec /usr/local/gloups-monitoring/mcp-grafana/2.1.1/mcp-grafana \
  -t stdio --disable-write --usage-stats disabled \
  --enabled-tools search,datasource,prometheus,loki,tempo,dashboard,folder,alerting,navigation \
  --disable-api --loki-enforced-matchers 'service="gloups-api"' \
  --loki-guardrail-mode enforce --loki-guardrail-max-range 6h \
  --loki-guardrail-max-bytes 67108864 --max-loki-log-limit 100
LAUNCHER
install -d -o root -g wheel -m 0755 /usr/local/bin
install -o root -g wheel -m 0755 "$mcp_temp/launcher" /usr/local/bin/gloups-grafana-mcp
sudo -n -H -u gloups-monitoring test -r /etc/gloups/monitoring/mcp/service-account-token
sudo -n -H -u gloups-monitoring "$mcp_install_dir/mcp-grafana" --version
echo "Grafana MCP $mcp_version installed. Reload your MCP client from this repository."
