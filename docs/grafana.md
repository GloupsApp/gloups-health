# Open private Grafana

Use an authorized Cloudflare Access and SSH identity to forward the private
Grafana port to your computer.

```sh
cloudflared access login https://srv1.gloups.app
ssh -N -L 3000:127.0.0.1:3000 \
  -o 'ProxyCommand=cloudflared access ssh --hostname %h' gloups@srv1.gloups.app
```

Keep the forward running while you use [Grafana](http://localhost:3000).
Find the Gloups dashboard and query `gloups_api_database_ready` in
Prometheus to verify access. See the
[incident runbook](observability.md#investigate-an-incident).
