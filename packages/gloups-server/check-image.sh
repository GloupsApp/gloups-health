#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

api_image=${1:-gloups-api:smoke}
if [ "$#" -eq 0 ]; then
  docker build --file packages/gloups-server/Dockerfile --tag "$api_image" .
fi

api_fixture="gloups-image-${RANDOM}-$$"
api_password=$(openssl rand -hex 24)
api_env=$(mktemp)
chmod 0600 "$api_env"
cleanup() {
  docker rm --force --volumes "${api_fixture}-api" "${api_fixture}-postgres" >/dev/null 2>&1 || true
  docker network rm "$api_fixture" >/dev/null 2>&1 || true
  rm -f "$api_env"
}
trap cleanup EXIT

cat > "$api_env" <<EOF
NODE_ENV=production
API_HOST=127.0.0.1
API_URL=https://api.example.test
DATABASE_URL=postgresql://gloups:${api_password}@postgres:5432/gloups
AUTH_SECRET=$(openssl rand -hex 32)
EMAIL_DELIVERY_PROVIDER=resend
EMAIL_DELIVERY_URL=https://api.resend.com/emails
EMAIL_DELIVERY_TOKEN=synthetic-resend-credential-for-image-test
EMAIL_FROM=noreply@example.test
EOF

docker network create "$api_fixture" >/dev/null
docker run --detach --name "${api_fixture}-postgres" --network "$api_fixture" \
  --network-alias postgres --env "POSTGRES_PASSWORD=$api_password" \
  --env POSTGRES_USER=gloups --env POSTGRES_DB=gloups \
  postgres:18.6-bookworm@sha256:5c4783a8cc3f0074912164f94dfa1be4e043438f0f707cf968d7af9a0d31a2c8 >/dev/null
api_database_ready=0
for attempt in {1..60}; do
  if docker exec "${api_fixture}-postgres" pg_isready --host 127.0.0.1 -U gloups -d gloups >/dev/null 2>&1; then
    api_database_ready=1
    break
  fi
  sleep 1
done
if [ "$api_database_ready" -ne 1 ]; then
  echo "Image-test PostgreSQL did not become TCP-ready" >&2
  exit 1
fi

docker run --rm --network "$api_fixture" --env-file "$api_env" \
  --read-only --cap-drop ALL --security-opt no-new-privileges:true --tmpfs /tmp \
  "$api_image" node packages/gloups-server/dist/migrate.js
docker run --detach --name "${api_fixture}-api" --network "$api_fixture" \
  --env-file "$api_env" --read-only --init --cap-drop ALL \
  --security-opt no-new-privileges:true --tmpfs /tmp "$api_image" >/dev/null

docker exec --interactive "${api_fixture}-api" node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
let ready = false;
for (let attempt = 0; attempt < 100; attempt += 1) {
  try {
    ready = (await fetch('http://127.0.0.1:4345/healthz')).ok;
    if (ready) break;
  } catch {}
  await setTimeout(100);
}
assert.ok(ready, 'Container must become database-ready');
assert.equal(process.getuid(), 1000, 'Runtime must use the unprivileged node user');
assert.equal((await fetch('http://127.0.0.1:4345/api/me')).status, 401);
for (const path of ['/healthz', '/api/me', '/api/auth/ok', '/unknown']) {
  const response = await fetch(`http://127.0.0.1:4345${path}`);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
  assert.match(response.headers.get('content-security-policy') ?? '', /upgrade-insecure-requests/);
}
assert.equal((await fetch('http://127.0.0.1:4345/metrics')).status, 404);
const metrics = await (await fetch('http://127.0.0.1:9464/metrics')).text();
assert.match(metrics, /gloups_api_database_ready 1/);
console.log('Production image: migrations, readiness, account admission, native security headers, private metrics, and non-root runtime passed.');
NODE
