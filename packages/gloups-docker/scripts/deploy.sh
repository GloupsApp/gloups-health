#!/usr/bin/env bash
# Builds an immutable image, sends it to the API guest over SSH, backs up
# PostgreSQL, and starts the release. The guest needs no registry access and no
# checkout. Run with `bun run api:deploy` from a clean, committed checkout.
set -euo pipefail

cd "$(dirname "$0")/../../.."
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
docker build --platform linux/arm64 --target gloups --file packages/gloups-docker/gloups/Dockerfile \
  --build-arg "REVISION=$api_revision" --tag "$api_image" .
docker image save "$api_image" | gzip -1 | "${api_ssh[@]}" "$api_guest docker image load"
"${api_ssh[@]}" "$api_guest tee /etc/gloups-api/compose.yaml > /dev/null" < packages/gloups-docker/docker-compose.yml

"${api_ssh[@]}" "$api_guest bash -s -- $api_image" < packages/gloups-docker/scripts/release.sh
