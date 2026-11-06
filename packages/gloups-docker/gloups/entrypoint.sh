#!/bin/sh
set -e

if [ "${DISABLE_DB_MIGRATIONS}" = "true" ]; then
  echo "Database migrations are disabled, skipping..."
else
  echo "Running database migrations..."
  bun src/db/migrate.ts
fi

# Continue with the image's command.
exec "$@"
