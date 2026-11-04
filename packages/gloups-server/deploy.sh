#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
if [ -n "$(git status --porcelain)" ]; then
  echo 'Commit the release first; deployment requires a clean checkout.' >&2
  exit 1
fi

api_revision=$(git rev-parse HEAD)
api_image="gloups-api:${api_revision}"
api_host=${GLOUPS_DEPLOY_HOST:-gloups@srv1.gloups.app}
api_ssh=(ssh -o 'ProxyCommand=cloudflared access ssh --hostname %h' -o BatchMode=yes -o ConnectTimeout=30 "$api_host")
api_guest='sudo -H -u gloups-api /usr/local/lima/2.2.1/bin/limactl shell gloups-api sudo'

"${api_ssh[@]}" "$api_guest test -s /etc/gloups-api/secrets.env"
docker build --platform linux/arm64 --file packages/gloups-server/Dockerfile \
  --build-arg "REVISION=$api_revision" --tag "$api_image" .
docker image save "$api_image" | gzip -1 | "${api_ssh[@]}" "$api_guest docker image load"
"${api_ssh[@]}" "$api_guest tee /etc/gloups-api/compose.yaml > /dev/null" < packages/gloups-server/compose.production.yaml

"${api_ssh[@]}" "$api_guest bash -s -- $api_image" <<'REMOTE'
set -euo pipefail
{
cd /etc/gloups-api
chmod 0600 secrets.env compose.yaml
export API_IMAGE=$1
compose=(docker compose --env-file secrets.env --file compose.yaml)
"${compose[@]}" config --quiet
"${compose[@]}" up --detach --wait --wait-timeout 120 postgres

# Take a logical backup before applying reviewed migrations. Keep backups on
# the production disk; copy them off the machine through a private channel.
umask 077
backup="/var/backups/gloups-api/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ).dump"
"${compose[@]}" exec --interactive=false --no-TTY postgres pg_dump -U gloups -d gloups --format=custom > "$backup"
"${compose[@]}" run --rm --no-deps --interactive=false migrate

if ! "${compose[@]}" up --detach --no-deps --wait --wait-timeout 120 api; then
  if [ -s release.env ]; then
    echo 'Readiness failed; restoring the previous application image.' >&2
    export API_IMAGE=$(sed -n 's/^API_IMAGE=//p' release.env)
    "${compose[@]}" up --detach --no-deps --wait --wait-timeout 120 api
  fi
  exit 1
fi

if [ -f release.env ]; then
  cp release.env previous-release.env
fi
printf 'API_IMAGE=%s\n' "$API_IMAGE" > release.env
"${compose[@]}" ps
} < /dev/null
REMOTE
