# Operate the API

Use the [local setup](../README.md#run-locally) for development. This guide
covers provider configuration, email delivery, and production deployment.

## Apple, Google and linked methods (GLO-6)

Register the providers you want to use. `GET /api/auth/providers` lists
configured providers, which controls the buttons the Expo app shows.

1. Create a Google **Web application** OAuth client. Register
   `${API_URL}/api/auth/callback/google` and set `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server).
2. Associate an Apple **Services ID** with the primary app ID for
   `app.gloups.health`. Register the HTTPS domain and
   `${API_URL}/api/auth/callback/apple`. Set `APPLE_CLIENT_ID` to the
   Services ID and `APPLE_CLIENT_SECRET` to its signed client-secret JWT.
   Renew the JWT before expiry. [Apple setup](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web).
3. Set the complete credential pair in the private API environment. Leave
   both keys empty for an unused provider. A partial pair fails startup.

Before enabling production sign-in, register both providers' security
notification endpoints as applicable.

| Provider | Registration                                           | Endpoint and payload                                                                                                           |
| -------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Apple    | Primary App ID                                         | `${API_URL}/api/auth/provider-notifications/apple`, JSON `{ payload: JWT }`                                                    |
| Google   | RISC stream in the OAuth client's Google Cloud project | `${API_URL}/api/auth/provider-notifications/google`, signed Security Event Token with `Content-Type: application/secevent+jwt` |

The API checks signature, algorithm, issuer, and audience against provider
keys. Revocations invalidate the affected identity's sessions and persist
across restarts. Duplicate or older signals cannot override a newer decision.
A disabled Google method requires a newer account-enabled signal.
[Apple notifications](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts).
[Google RISC](https://developers.google.com/identity/protocols/risc).

### Verify sign-in and linking

Run `bun run test:api` for synthetic provider tests. For real sign-in,
point native builds at a registered HTTPS test API using
`EXPO_PUBLIC_API_URL`. Use dedicated test identities. Test Google on iOS
and Android and Apple on iOS.

1. Open the provider consent page and cancel. Retry and complete sign-in.
2. Relaunch and confirm the session persists.
3. Sign in with an existing method, then explicitly link another one.
4. Sign out and confirm the app returns to the signed-out screen.

Linking requires a session authenticated within five minutes and still
active at callback completion. The API identifies provider accounts by
subject. Matching emails never merge identities. Explicit linking can use
a different provider email, including an Apple relay address. A known
Apple subject can reuse its linked email when Apple omits it.

Unlinking requires another available method and revokes sessions and
pending reset tokens. `POST /api/auth/methods/password` requires a recent,
verified session and can add the first password. Reset applies to existing
password credentials. Social-only accounts recover access through the
original provider. Verification and reset links expire after an hour and
are single use. Sends and failed redemptions are throttled.

## Configure email delivery

Production uses Resend with `EMAIL_DELIVERY_PROVIDER=resend`,
`EMAIL_FROM=noreply@gloups.app`,
`EMAIL_DELIVERY_URL=https://api.resend.com/emails`, and a sending-only,
domain-restricted key in `EMAIL_DELIVERY_TOKEN`. The default `http`
provider sends `{ recipient, kind, url }` and expects
`{ accepted: true }` only after the provider accepts delivery.

Better Auth returns a generic reset response. Check the safe
`AUTH_EMAIL_DELIVERY_FAILED` event when delivery fails behind HTTP 200.
See [operational investigation](observability.md#investigate-an-incident).

## Deploy to production

The API and PostgreSQL run in Docker on a dedicated Ubuntu ARM64 VM on
`srv1`. [Gloups infra](https://github.com/GloupsApp/infra) owns the Lima
service, forwarding, Cloudflare ingress, and Prometheus target.

1. Bootstrap the VM with infra's `playbooks/api.yml`.
2. Create root-only `/etc/gloups-api/secrets.env` inside the VM using the
   [production example](../apps/api/.env.production.example). The deploy
   script supplies `API_IMAGE`. Use a strong `AUTH_SECRET`, HTTPS for the
   API and email delivery endpoint, and a random hex PostgreSQL password
   safe for use in a database URL. Keep a private backup.
3. From a clean, committed checkout with Docker and Cloudflare SSH access,
   run these commands.

   ```sh
   bun run api:image:check
   bun run api:deploy
   ```

The [deploy script](../apps/api/deploy.sh) builds an image tagged with the
commit, transfers it, backs up PostgreSQL, runs migrations, and waits for
readiness. If startup fails, it restores the previous app image. Review
migration compatibility before deployment. Database rollback is manual.

Cloudflared reaches the loopback API on port 4345. Lima forwards that port
and the separate private metrics port 9464. PostgreSQL stays inside the
VM. Enable `TRUST_CLOUDFLARE_PROXY` only for the trusted tunnel path.
The API accepts a valid `CF-Connecting-IP` from loopback peers.

## Inspect or roll back a release

Inside the VM, inspect the running release.

```sh
cd /etc/gloups-api
sudo docker compose --env-file secrets.env --env-file release.env -f compose.yaml ps
```

Use the same prefix with `logs --tail 100 api` for logs. To restore the
previous app image, use `previous-release.env` in place of `release.env`
and run `up -d --no-deps --wait api`. Store PostgreSQL backups from
`/var/backups/gloups-api` off-host before replacing the machine or VM.
The public `/healthz` checks the database.

## Synthetic companion inference

The test runtime can generate briefs with `LOCAL_SYNTHETIC_COMPANION=true`.
Set `SYNTHETIC_INFERENCE_ACCOUNT_LIMIT` for the number of accepted requests
per account per UTC day and `SYNTHETIC_INFERENCE_GLOBAL_UNITS` for the total
test allocation. The defaults are four requests and 30 test units. The units
exercise budget accounting and have no currency value. Live inference requires
the approved route, evaluated provider, and approved spending policy.

Use the disposable test database to pause new dispatch without restarting
the API or changing the app.

```sql
UPDATE companion_inference_control SET paused = true WHERE singleton;
SELECT paused FROM companion_inference_control WHERE singleton;
SELECT allocated_units FROM companion_inference_budget WHERE singleton;
```

Submit a request with a fresh preview revision and verify that the response
reports `disabled`. Check that history and a manual check-in still work.
Set `paused = false` in the same row to resume test dispatch. The pause and
resume operations leave the existing allocation in place.

A brief reserves three units. When the synthetic provider reports one unit,
settlement releases two and leaves one allocated. A retry with the same
request ID replays the stored outcome. If the provider exits before reporting
usage, the three reserved units stay allocated. The global counter survives
API restarts and account deletion.

The Grafana full-stack dashboard uses the synthetic inference outcome and
budget-unit counters. In the test environment, look for `account_limit`,
`global_limit`, or `disabled` outcomes to confirm a rejected request. Compare
the reserved, settled, released, and unconfirmed stages with the current
database allocation. The counters use outcome and stage labels.
