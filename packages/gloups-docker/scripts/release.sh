#!/usr/bin/env bash
# Runs on the API guest. Takes the image to start as its only argument.
set -euo pipefail
{
cd "${GLOUPS_RELEASE_DIR:-/etc/gloups-api}"
chmod 0600 secrets.env compose.yaml
export API_IMAGE=$1
compose=(docker compose --env-file secrets.env --file compose.yaml)
"${compose[@]}" config --quiet
"${compose[@]}" up --detach --wait --wait-timeout 120 postgres

# Back up before the new image migrates. Keep backups on the production disk,
# and copy them off the machine through a private channel.
umask 077
backups=${GLOUPS_BACKUP_DIR:-/var/backups/gloups-api}
backup="$backups/pre-deploy-$(date -u +%Y%m%dT%H%M%SZ).dump"
"${compose[@]}" exec --interactive=false --no-TTY postgres pg_dump -U gloups -d gloups --format=custom > "$backup"

if ! "${compose[@]}" up --detach --no-deps --wait --wait-timeout 120 api; then
  if [ -s release.env ]; then
    echo 'Readiness failed; restoring the previous application image.' >&2
    API_IMAGE=$(sed -n 's/^API_IMAGE=//p' release.env)
    export API_IMAGE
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
