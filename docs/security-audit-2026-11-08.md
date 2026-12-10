# Security audit — 2026-11-08

> [!NOTE]
> Archived. This audit reviewed the API as it ran before the move to
> Cloudflare Workers and Alchemy. Its file paths and leads describe that
> revision, not the current code.

This audit reviewed revision
[`0e1e46c`](https://github.com/GloupsApp/gloups-health/commit/0e1e46cec233026b8d22d12a2e9cae7bfd7d97d1)
of this repository. It was source-only: no code ran, nothing was installed, and
no deployed service was contacted. It confirmed no vulnerability. It left 37
leads that need validation. Each lead is a source-backed path whose outcome
depends on a runtime or deployment fact that source alone cannot show. The
deployment side is covered by the matching audit in
[GloupsApp/infra](https://github.com/GloupsApp/infra).

## How it ran

- Agents mapped the stack, the signed-in and anonymous entry points, and the
  trust boundaries, then split the code into 51 coverage units.
- Hunters reviewed the units in four waves. A coverage critic checked each wave
  for gaps, and a final critic found none.
- Two independent agents checked every lead against current source.
- A confirmed finding needs a bounded local test. No sandbox with network, memory,
  process and disk limits was available, so every surviving lead stays at
  "needs validation" and carries no severity.

The full records, with traces, blockers and test plans, are kept outside the
repository in the maintainer's audit workspace.

## Result

The access-control units for the journal, planning, progress and coaching
found no lead. Every authenticated handler takes the user from `CurrentUser`.
Stores that write by id do so only after a load scoped to that user. The
sign-in configuration units found no lead either: bearer tokens require a
signature, and cookies are stripped on the sign-in passthrough.

The leads cluster in five areas:

1. Data crossing accounts or boundaries. The photo analysis cache is shared by
   every account. A sign-out forced by the server leaves the offline queue on
   the phone. The coach tools act on catalogue text. Accounts from before
   sign-in sit outside export and erasure.
2. Privacy page drift. Model requests send fields that the privacy page does not
   list. The privacy page must match what the app sends.
3. Billing. The paid tier can outlive a transfer or an expired subscription.
4. Continuous integration. Unreviewed same-repository and Dependabot pull
   requests run on the self-hosted runners.
5. Cost and availability. Model calls, outbound catalogue fetches, request
   bodies, the database pool and disk use lack some bounds.

## Leads

Priority is a review order, not a severity.

| Priority | Lead                                                                                                                                                                                                | Main source                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| P1       | A store subscription moved to another account leaves the original account on the paid tier indefinitely                                                                                             | `packages/gloups-server/src/account/domain/quota.ts:19`                               |
| P1       | Behind the shipped Docker topology, every proxied client may share one rate-limit bucket                                                                                                            | `packages/gloups-server/src/http/rate-limit.ts:86`                                    |
| P1       | Coach meal tools act on third-party catalogue text without binding to what the user asked                                                                                                           | `packages/gloups-server/src/logging/application/meals.ts:293`                         |
| P1       | Dependabot and other unreviewed same-repo pull requests run on the shared self-hosted runners that also run main                                                                                    | `.github/workflows/ci-docker.yml:35`                                                  |
| P1       | Model prompts send pregnancy or breastfeeding status, past plates, learned portions and past corrections that the privacy page and consent screen do not list                                       | `packages/gloups-server/src/ai/opencode-agent.ts:245`                                 |
| P1       | Paid tier is a flag set by whichever billing webhook arrives last; the stored expiry is never enforced, and stale, transferred or refunded subscriptions can keep unlimited access                  | `packages/gloups-server/src/account/domain/quota.ts:19`                               |
| P1       | Photo analysis cache shares one account's context-shaped estimation, and the fact of a prior upload, with any account that sends the same image bytes                                               | `packages/gloups-server/src/logging/http/photo.routes.ts:60`                          |
| P1       | Search warm-up builds image file paths from unvalidated catalogue barcodes                                                                                                                          | `packages/gloups-server/src/catalog/infrastructure/disk-catalog-images.ts:79`         |
| P1       | Stored third-party image URL is fetched with no scheme or host allowlist and the result is served publicly                                                                                          | `packages/gloups-server/src/catalog/http/catalog.routes.ts:116`                       |
| P1       | The Better Auth migration keeps every pre-sign-in account's health data but drops the only identifiers that let its owner export or erase it                                                        | `packages/gloups-server/scripts/purge-photos.ts:33`                                   |
| P1       | When the server forces a sign-out, the phone keeps the old account's offline queue and Health flags, and the next account to sign in receives them                                                  | `packages/gloups-mobile/src/queue/pending.ts:156`                                     |
| P2       | A deleted meal's correction text stays on the server and keeps being sent to the model provider                                                                                                     | `packages/gloups-server/src/logging/infrastructure/analysis/prompt.ts:69`             |
| P2       | API listener runs with Bun's idle timeout disabled and reads request bodies with no deadline                                                                                                        | `packages/gloups-server/src/http/request.ts:40`                                       |
| P2       | Anyone can mint free AI allowances by opening unverified accounts, and no aggregate bound applies by default                                                                                        | `packages/gloups-server/src/ai/opencode-agent.ts:150`                                 |
| P2       | Email sign-up tells any anonymous caller whether an address already has a Gloups account                                                                                                            | `packages/gloups-server/src/account/http/sign-in.routes.ts:77`                        |
| P2       | Free-tier analysis quota is refunded after the model has already run on a requester-steerable outcome, so a free account's model calls are bounded only by the per-IP route limiter                 | `packages/gloups-server/src/account/infrastructure/drizzle-quota-ledger.ts:65`        |
| P2       | One coach question can fan out to unbounded parallel log_meal analyses over six rounds, and the coach rounds themselves skip the model semaphore                                                    | `packages/gloups-server/src/ai/opencode-agent.ts:225`                                 |
| P2       | POST /meals/:id/tips runs a model call on every request with no quota, cache or per-meal limit                                                                                                      | `packages/gloups-server/src/ai/opencode-agent.ts:225`                                 |
| P2       | Production iOS builds resolve the Google sign-in pods from CocoaPods trunk with no lockfile, outside the npm pinning, cooldown and audit                                                            | `packages/gloups-mobile/eas.json:9`                                                   |
| P2       | Request bodies are inflated and parsed before authentication and before any rate limit                                                                                                              | `packages/gloups-server/src/http/request.ts:65`                                       |
| P2       | Symbol upload unpacks an unbound EAS build's dSYM archives into one shared directory on the release workstation, so one archive's symlink may redirect another archive's writes                     | `packages/gloups-mobile/scripts/upload-symbols.ts:88`                                 |
| P2       | change-password and verify-password run scrypt under the generic 60-a-minute auth limit, not the 5-a-minute password limit                                                                          | `packages/gloups-server/src/account/infrastructure/better-auth-identity.ts:46`        |
| P2       | gloups://log?q= starts a text analysis that files a meal in the journal, and can spend quota, with no user gesture                                                                                  | `packages/gloups-server/src/logging/application/analysis.ts:78`                       |
| P3       | Anonymous catalogue image requests grow persistent disk use with no enforced aggregate or per-file byte bound                                                                                       | `packages/gloups-server/src/catalog/infrastructure/disk-catalog-images.ts:79`         |
| P3       | Anonymous telemetry accepts any event timestamp, which then sets the ClickHouse partition and the 90-day TTL                                                                                        | `packages/gloups-docker/clickhouse/mobile-events.sql:16`                              |
| P3       | Any signed-in account can spend the server-wide Open Food Facts allowance that every user's barcode lookups depend on                                                                               | `packages/gloups-server/src/catalog/infrastructure/openfoodfacts.ts:100`              |
| P3       | Cached photo analyses store a new full-size original on every request, with no quota and no per-user storage bound                                                                                  | `packages/gloups-server/src/logging/infrastructure/analysis/disk-photo-storage.ts:38` |
| P3       | Catalogue macro fill runs an unmetered model call on every lookup of an unfilled product and never remembers a failure                                                                              | `packages/gloups-server/src/ai/opencode-agent.ts:225`                                 |
| P3       | Catalogue search runs name ILIKE with an unbounded, unescaped pattern that the lower(name) trigram index cannot serve, on a shared 10-connection pool with no statement timeout or request deadline | `packages/gloups-server/src/catalog/infrastructure/drizzle-products.ts:99`            |
| P3       | Meal photo thumbnail decodes stored upload bytes with sharp's default 268 Mpx cap as the only bound: no application dimension cap, real-format check or deadline                                    | `packages/gloups-server/src/logging/infrastructure/analysis/disk-photo-storage.ts:73` |
| P3       | Offline catalogue file gets the generic 600-per-hour per-address limit, with no per-account or size-aware budget                                                                                    | `packages/gloups-server/src/catalog/http/catalog.routes.ts:63`                        |
| P3       | POST /planned stores unbounded strings and lists that later become meals, shopping rows and model prompts                                                                                           | `packages/gloups-server/src/planning/infrastructure/week-prompt.ts:68`                |
| P3       | Photo analyses queue on the 4-permit model semaphore with no bound or deadline, detached from the client, each holding the decoded photo, a base64 copy and probably the request body               | `packages/gloups-server/src/ai/opencode-agent.ts:225`                                 |
| P3       | Photo and batch event streams can hold a shared model permit for as long as a connected client stops reading, with no send deadline                                                                 | `packages/gloups-server/src/ai/sse.ts:41`                                             |
| P3       | Requests waiting on a per-user lock each hold one of the 10 shared pool connections, with no acquire, lock or statement timeout                                                                     | `packages/gloups-server/src/progress/infrastructure/weight-lock.ts:10`                |
| P3       | Social sign-in without an ID token stores a body-sized verification row that this deployment never deletes                                                                                          | `packages/gloups-server/src/account/infrastructure/better-auth-database.ts:118`       |
| P3       | The daily analysis ceiling forgets the analyses of deleted accounts, so account churn spends past it                                                                                                | `packages/gloups-server/src/account/application/quota.ts:62`                          |

## Coverage gaps

- One unit was deferred when hunting stopped: accounts whose only sign-in method
  disappears, through revoked Apple consent, a deleted Google account, or a
  forgotten password with no reset flow.
- One unit is blocked: checking the locked dependency tree against advisories
  needs network access.

## Next steps

- Confirm or reject leads with small tests against dummy data and a disposable
  database. Each record carries a local test plan.
- Run the owner-observed checks for leads that depend on the deployment: the
  proxy in front of the API, provider settings, and the runner configuration.
- For the privacy page lead, compare the deployed page with the prompt fields
  the record lists, and update the page if they differ.
