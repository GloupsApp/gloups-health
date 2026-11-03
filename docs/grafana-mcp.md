# Connect to Grafana MCP

The shared `grafana` MCP server runs over Cloudflare SSH on `srv1`. Each
client connection starts a stdio process with Viewer access. Grafana
credentials stay on the server.

Use it to discover dashboards and query Prometheus, Loki, and Tempo.
Loki is scoped to `service="gloups-api"`, with up to six hours, 64 MiB
of estimated scan, and 100 log lines per query. The launcher disables
writes and raw API tools. See the
[incident runbook](observability.md#investigate-an-incident).

## Connect a developer checkout

1. Install `cloudflared`. Ensure `bash`, `git`, `ssh`, and
   `cloudflared` are on the client's `PATH`. On macOS, use
   `brew install cloudflared`.
2. Load your authorized key into the SSH agent. Sign in to Cloudflare
   Access and confirm SSH, accepting the verified server host key.

   ```sh
   cloudflared access login https://srv1.gloups.app
   ssh -o 'ProxyCommand=cloudflared access ssh --hostname %h' gloups@srv1.gloups.app
   ```

3. Open this Git checkout, trust it, and enable the repository MCP
   configuration. Reload the client or start a new chat. Codex reads
   [`.codex/config.toml`](../.codex/config.toml) and Claude Code reads
   [`.mcp.json`](../.mcp.json).
4. List Grafana datasources, find the Gloups dashboard, and query
   `gloups_api_database_ready` in Prometheus to verify live access.

The launcher uses noninteractive SSH and sudo. Your SSH identity needs
permission to run
`sudo -n -H -u gloups-monitoring /usr/local/bin/gloups-grafana-mcp`.
For another authorized identity, set
`GLOUPS_GRAFANA_SSH_HOST=alice@srv1.gloups.app` in the client's environment
before launch.

## Open dashboard links

Grafana generates links for `http://localhost:3000`. Keep this forward
running in a separate terminal while using the browser.

```sh
ssh -N -L 3000:127.0.0.1:3000 \
  -o 'ProxyCommand=cloudflared access ssh --hostname %h' gloups@srv1.gloups.app
```

## Install or repair the server

A maintainer with administrative SSH access runs this from the root.

```sh
bash tools/setup-grafana-mcp.sh
```

The script pins and verifies the upstream server. It expects the infra
monitoring host, the `gloups-monitoring` user, and Grafana's admin password
file. It creates or reuses the `gloups-health-mcp` Viewer account and stores
its token at `/etc/gloups/monitoring/mcp/service-account-token`, readable
only by the monitoring user and root. Revoke the old service account
token and rerun setup to rotate it. See
[Gloups infra](https://github.com/GloupsApp/infra) and
[Grafana MCP documentation](https://grafana.com/docs/grafana/latest/ai-tools/mcp/).

## Troubleshoot access

For `Transport closed` or a stale tool list, reconnect after the tunnel
or server restarts. If the server fails to launch, test SSH manually.
Check the Access session, unlocked key, verified host key, and
noninteractive sudo. Open the client from the Git checkout. A maintainer
can rerun setup to repair a missing launcher or invalid service token.
