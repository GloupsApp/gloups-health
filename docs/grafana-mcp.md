# Grafana MCP

The repository includes a shared `grafana` MCP server configuration for Codex
and Claude Code. It starts the official
[Grafana MCP server](https://grafana.com/docs/grafana/latest/ai-tools/mcp/)
on `srv1` through the existing Cloudflare SSH tunnel. Each client connection
starts its own stdio process; there is no persistent MCP daemon or public MCP
endpoint.

The server runs as `gloups-monitoring` and connects to Grafana at
`http://127.0.0.1:3000`. A dedicated Viewer service account and
`--disable-write` permit dashboard discovery, Prometheus queries, alert
inspection, and resource links. Dashboard and alert changes are unavailable.
The service account token stays on the server; developers do not need a local
Grafana token or an environment file. Usage reporting is disabled.

The [observability guide](observability.md) covers the provisioned logs and
traces, interpretation of user outcomes, and the investigation procedure. The
launcher enables read-only Loki and Tempo tools alongside Prometheus. Loki
queries are restricted to the safe `service="gloups-api"` stream, six-hour
windows, 64 MiB of estimated scan, and at most 100 log lines; raw API tools remain
disabled so they cannot bypass those restrictions.

## Developer setup

1. Install `cloudflared`, and make `bash`, `git`, `ssh`, and `cloudflared`
   available on the MCP client's `PATH`. On macOS, use
   `brew install cloudflared`.
2. Have an authorized SSH key loaded in your SSH agent and access to
   `gloups@srv1.gloups.app` through Cloudflare Access. Authenticate with:

   ```sh
   cloudflared access login https://srv1.gloups.app
   ```

3. Confirm SSH access and accept the server's verified host key before starting
   the MCP client:

   ```sh
   ssh -o 'ProxyCommand=cloudflared access ssh --hostname %h' gloups@srv1.gloups.app
   ```

4. Open this checkout as the client's workspace. Trust the repository and
   enable its MCP configuration when prompted, then reload the client or start
   a new chat. Codex reads `.codex/config.toml`; Claude Code reads `.mcp.json`.

The launcher uses noninteractive SSH and sudo. The SSH identity needs permission
to run
`sudo -n -H -u gloups-monitoring /usr/local/bin/gloups-grafana-mcp`.
Authenticate and unlock your SSH key before opening the MCP client; it cannot
answer login, password, or host-key prompts.

To use another provisioned SSH identity, export the override before launching
the MCP client:

```sh
export GLOUPS_GRAFANA_SSH_HOST=alice@srv1.gloups.app
```

The tracked configurations locate the launcher from the current Git checkout,
so they also work in worktrees and from repository subdirectories. They contain
no developer-specific filesystem paths or credentials.

## Server setup and maintenance

A maintainer with administrative SSH access runs this once from the repository
root, or again after rebuilding the monitoring host:

```sh
bash tools/setup-grafana-mcp.sh
```

The setup pins
[Grafana MCP v2.1.1](https://github.com/grafana/mcp-grafana/releases/tag/v2.1.1),
verifies its release checksum, and provisions the server launcher and Viewer
service account. Existing Grafana remains managed by the
[infra repository](https://github.com/GloupsApp/infra). The setup script uses the
same `GLOUPS_GRAFANA_SSH_HOST` override as the client launcher.

Setup expects infra's existing macOS ARM64 monitoring host, `gloups-monitoring`
user, and Grafana admin password file. It creates the `gloups-health-mcp` Viewer
account and stores its token at
`/etc/gloups/monitoring/mcp/service-account-token`, readable only by the
monitoring user and root. Repeated setup reuses the account and valid token.
The token has no expiry; to rotate it, revoke its token in Grafana's service
account settings and rerun setup. A revoked token is replaced automatically.

The runtime command is fixed on the server and does not accept extra tool flags
from clients. Grafana credentials are read from the server's restricted token
file rather than passed as command arguments. A new client connection uses the
current server launcher and token.

Grafana currently generates browser links for `http://localhost:3000`. To open
them locally, keep an SSH forward running in a separate terminal:

```sh
ssh -N -L 3000:127.0.0.1:3000 \
  -o 'ProxyCommand=cloudflared access ssh --hostname %h' gloups@srv1.gloups.app
```

## Verify and troubleshoot

Reconnect an existing MCP client after a tunnel or server reload if it reports
`Transport closed` or retains the previous tool list. Each connection starts its
own SSH process; a fresh connection loads the current read-only log and trace
tools. This client-session failure is separate from datasource health.

In an MCP-enabled chat, ask the assistant to list Grafana datasources, find the
Gloups overview dashboard, and query `gloups_api_database_ready` through the
Prometheus datasource. These checks exercise the tunnel, authentication,
dashboard access, and a live datasource query.

If the MCP server cannot start, run the SSH command above manually and check
that Cloudflare Access is still authenticated, the SSH agent has the correct
key, the verified host key is present, and noninteractive sudo is permitted.
The client must run from this Git checkout. If the remote launcher is missing,
ask a maintainer to run the server setup script. If Grafana reports an
authentication failure, a maintainer should rerun setup to repair the dedicated
service account token.
