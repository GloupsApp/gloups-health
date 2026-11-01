#!/usr/bin/env bash
set -euo pipefail

# Keep stdout exclusively for the MCP stdio protocol.
for dependency in ssh cloudflared; do
  if ! command -v "$dependency" >/dev/null 2>&1; then
    echo "Grafana MCP requires $dependency in PATH. See docs/grafana-mcp.md." >&2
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
  -o ServerAliveInterval=30 \
  -o ServerAliveCountMax=3 \
  "$mcp_host" \
  'sudo -n -H -u gloups-monitoring /usr/local/bin/gloups-grafana-mcp'
