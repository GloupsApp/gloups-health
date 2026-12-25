# Gloups API

One Cloudflare Worker, [`src/GloupsWorker.ts`](src/GloupsWorker.ts), answers
`api.gloups.app`. It hosts the health journal, whose rules are in
[`@gloups/domain`](../gloups-domain/README.md), and adds what a journal needs
around it: accounts, agents, photos, a food catalogue, purchases and telemetry.

## Run it locally

From the repository root:

```sh
bun install --frozen-lockfile
bun run contracts:build
cp packages/gloups-server/.env.example .env
bun run dev
```

Everything runs in a local workerd, with empty databases and no Docker. The API
is at `http://127.0.0.1:3000`, the [web](../gloups-web/README.md) at port 3001
and the landing page at port 4321. `http://127.0.0.1:3000/healthz` says whether
the API can reach its database.

[`.env.example`](.env.example) explains each setting, and
[`src/Settings.ts`](src/Settings.ts) reads them all while the Worker is
declared: a value read later is not bound to it. Production refuses to deploy
without them, and names those it lacks. Elsewhere, a missing one turns its
feature off.

## Where things are

| Path | Holds |
| --- | --- |
| `src/Identity/` | Accounts, sessions and agents' grants, on the D1 database `AccountsDb` |
| `src/Edge/` | Routes outside the journal, rate limits, `/.well-known`, `/healthz` |
| `src/Agents/` | The MCP endpoint and its tools |
| `src/Photos/` | Meals' photos, on R2 |
| `src/Library/` | The food catalogue and shared estimates, on the D1 database `LibraryDb` |
| `src/Billing/` | What the store says of a subscription |
| `src/Spend/` | What each call to the model cost |
| `src/Telemetry/` | The only way out for traces, logs, metrics and the app's events |
| `migrations/` | The SQL of both databases. Better Auth makes its own tables at each deploy |
| `scripts/` | What the owner runs by hand |
| `test/worker/` | Tests that need a Worker |

The journal lives in Durable Objects. They, both databases and both buckets are
declared with `jurisdiction: 'eu'`. [`pins.test.ts`](test/worker/pins.test.ts)
fixes that, and the names of what holds people's data: under another name,
production would start empty.

## Start in under a second

Cloudflare refuses a deploy whose Worker takes more than a second of CPU to load,
and counts it on machines whose speed varies. Reading code is most of that, so
[`start.test.ts`](test/worker/start.test.ts) fails, in the `worker` job of CI,
when what loads at the start grows past 2.45 million characters. What few requests
need comes with `import()` when one asks: the model's prompts and food table, and
the agents' server. The OAuth provider comes with the first request. The rest of
Better Auth stays at the start: nearly every request checks a session, and the
free plan gives a request 10 ms.

What is no longer loaded at the start is paid by the first request of an isolate
that needs it. Measured in local workerd, on a fast Mac: 22 ms for an agent, 20
for a meal to read, 4 for a tip or the macros of a product. A meal is read in a
Durable Object, which has 30 seconds. Past the limit Cloudflare answers with error
1102, so look for it in the Worker's metrics ("Exceeded CPU limit") after a
change here.

`FAST_START`, in [`GloupsWorker.ts`](src/GloupsWorker.ts), changes how the bundle
is made, and `new_module_registry` keeps the files of an `import()` from being
compiled at the start.

## Answer a request

| Address | Answered by |
| --- | --- |
| `/api/*` | The journal, with the commands and views `GloupsApi` names |
| `/api/auth/*` | [Better Auth](#sign-people-in) |
| `/api/me/agents`, `/api/telemetry/mobile`, `/media/*`, `/catalog/*`, `/billing/webhook` | `EdgeApi`, in [`@gloups/contracts`](../gloups-contracts/src/edge-api.ts) |
| `/mcp`, `/.well-known/*` | [Agents](#connect-agents) |
| Anything else | `503` with `Retry-After`: apps from before the rebuild then keep the meals they have not sent |

The router takes the most exact address, so the order of the layers says
nothing.

A rule about food, weight, plans or the coach goes in the domain. An endpoint
goes in `EdgeApi` only when it is neither a command nor a view, such as bytes or
a webhook. Give it a middleware that says who may call it, a `success` schema,
and an error without detail.

What the domain asks of the outside (`AccountDirectory`, `PhotoStore`,
`Catalogue`) is declared there and implemented here. `Ports` and `Hosted`, in
`GloupsWorker.ts`, are the only place where services are wired.

## Model provider

[`@gloups/ai`](../gloups-ai/README.md) makes the calls. Production and `staging`
ask Gemma 4 on [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/),
for words and for photos, through the Worker's `AI` binding: no key and no
address. Previews and local runs answer from a script, at no cost, and have no
binding: nothing imitates it, so a local Worker that had it would ask the real
account.

The account is on the free plan: 10,000 neurons a day. Everybody shares them,
with `staging` and the evaluations. A typed meal takes 50 to 70, so a day holds
about 150. Past them every call fails with `ai_used_up`: the person is told so,
may log by hand, and gets the analysis or the question back. Nothing is billed.
Workers AI in the Cloudflare dashboard shows what was used since midnight UTC,
which can be 0 while calls are still refused.

Cloudflare's page says that they start again at 00:00 UTC. They do not: our
account was still refused at 03:06 UTC, and [others measure](https://github.com/cloudflare/cloudflare-docs/issues/34137)
about 24 hours after the last use, like a sliding day. So the app promises no
hour, and offers to ask again at once: some may be back at any moment, and a
refusal costs nothing. Workers Paid ends the wait, and bills what is past the
10,000.

`GLOUPS_AI_PROVIDER=anthropic` asks [Claude](https://platform.claude.com/docs)
instead, with `ANTHROPIC_API_KEY`: Haiku 5.5 for words and Sonnet 5.5 for photos.
The deploy workflow sets who answers. To change it, change these in the same pull
request:

- `GLOUPS_AI_PROVIDER` in [`deploy.yml`](../../.github/workflows/deploy.yml);
- the [privacy policy](../gloups-front/src/data/privacy.ts);
- the app's consent screen and its notice of a new policy, in both languages
  (`consent.points.ai` and `policy.body`), and what the paywall says of the
  shared allowance (`paywall.shared`);
- [`CONSENT_VERSION`](../gloups-mobile/src/sync/consent.ts), so that everyone is
  asked again, and the day of the policy: `POLICY` in
  [`policy-notice.ts`](../gloups-mobile/src/session/services/policy-notice.ts),
  with `PUBLISHED` on the front.

Release the app first, and switch the server once people have it: an app from
before asks for consent to the wrong provider.

Claude is billed per token, from a credit balance. Calls to it ask for inference
in the United States (`inference_geo`), which costs 1.1 times the list price.

Each call writes its tokens and list price in `ai_spend`. For Gemma that is what
it would cost on the paid plan, and divided by 0.000011 it is the neurons it took.
To read the last 30 days, by purpose and by person:

```sh
bun packages/gloups-server/scripts/spend-report.ts --database <id of AccountsDb>
```

## Sign people in

Sign-in is [Better Auth](https://www.better-auth.com), set up in
[`Auth.ts`](src/Identity/Auth.ts):

| Endpoint                        | Body                                                           |
| ------------------------------- | -------------------------------------------------------------- |
| `POST /api/auth/sign-up/email`  | `{ email, password, name: "" }`                                |
| `POST /api/auth/sign-in/email`  | `{ email, password }`                                          |
| `POST /api/auth/sign-in/social` | `{ provider: "apple" \| "google", idToken: { token, nonce } }` |
| `POST /api/auth/sign-out`       | `{}`, with the token                                           |

A successful sign-in answers the signed session token in the `set-auth-token`
header. The app sends it as a bearer token, in the message of a call and in a
header of a live read, and one without its signature is refused. No cookie goes
to or from the app. The web keeps its session in a cookie, which counts only on
a request the web itself sent ([`WebCookie.ts`](src/Identity/WebCookie.ts)). A
session ends 60 days after its last use.

Hooks in [`Kept.ts`](src/Identity/Kept.ts) decide what is stored: an account
keeps its address, and no name, picture, IP address, device or provider token.

Apple and Google sign-in on the phone take the identity token of the native
sheet, so they need no secret. On the web they go through the browser:

- Google needs `GOOGLE_CLIENT_SECRET`, the secret of the first client in
  `GOOGLE_CLIENT_IDS`, with `https://api.gloups.app/api/auth/callback/google` as
  a redirect URI.
- Apple needs a Services ID with `https://api.gloups.app/api/auth/callback/apple`
  as its return URL, and a Sign in with Apple key. Apple takes a client secret
  for six months at most, so the API signs one from the key each month.

Password reset and email verification need a mail provider, which Gloups does
not have yet. Until then, Better Auth refuses an Apple or Google sign-in with the
address of a password account rather than joining the two: someone could have
signed up with an address that isn't theirs.

[`RateLimits.ts`](src/Edge/RateLimits.ts) counts calls per minute, by address, or
by person once signed in. Passwords get five tries a minute, by address and by
account. Limits of ten or fewer are counted strictly, by one Durable Object for
each caller ([`StrictCounter.ts`](src/Edge/StrictCounter.ts)), named after a
digest. It stores the count and when its minute ends, because Cloudflare drops an
object from memory after ten seconds without a call, and erases both when the
minute is over. The others use Cloudflare's counters, which are only about right:
on a preview, 90 calls in three seconds passed a limit of 60. Better Auth's own
limiter stays off, because it would store IP addresses.

## Connect agents

People connect an AI agent to their account through the MCP endpoint at `/mcp`,
behind OAuth 2.1. The OAuth server is Better Auth's
[OAuth provider plugin](https://www.better-auth.com/docs/plugins/oauth-provider).
Without a web address, agent access and `/mcp` are off.

An agent finds its way in from the endpoint itself:

1. `/mcp` answers a request without a token with `401` and a
   `WWW-Authenticate` header that points to
   `/.well-known/oauth-protected-resource/mcp`.
2. That document names the authorization server, whose metadata is at
   `/.well-known/oauth-authorization-server/api/auth`.
3. The agent registers itself at `/api/auth/oauth2/register` with no account,
   then sends the person to `/api/auth/oauth2/authorize` with PKCE and the
   `resource` of `/mcp`.
4. The API sends them to the web's `/sign-in`, then `/consent`, where they choose
   which scopes to allow. The web posts the answer to `/api/auth/oauth2/consent`
   and the browser returns to the agent with a code.
5. The agent swaps the code at `/api/auth/oauth2/token` for an access token,
   valid an hour, and a refresh token, valid 60 days.

The scopes are in
[`@gloups/contracts`](../gloups-contracts/src/agent-access.ts). None opens the
account, and there is no OpenID scope, so an agent never sees an email address.

Tokens are opaque and stored as SHA-256 digests.
[`AgentGrants.ts`](src/Identity/AgentGrants.ts) looks each one up on every
request, so disconnecting an agent ends its access at once. Better Auth's own
`/oauth2/delete-consent` and `/oauth2/update-consent` leave the tokens working,
so the API answers them, and the plugin's `/admin/` endpoints, with `404`.

An agent opens an MCP session, then sends each call apart. Cloudflare may hand
every one to another isolate, while the MCP server keeps sessions in memory, so
[`Mcp.ts`](src/Agents/Mcp.ts) opens a session again for each call. Keep nothing
about an agent between two calls.

The tools are in [`Tools.ts`](src/Agents/Tools.ts): `get_day`, `log_meal` and
`record_weight`. Each one checks its scope and runs as the person who granted the
token. A refused scope comes back as a tool error, not a protocol error. Tool
arguments never reach logs, metrics or span attributes.

`get_day` keeps the shape agents were built on, and
[`Answers.ts`](src/Agents/Answers.ts) empties what the grant does not cover:
planned meals need `plan:read`, the weight review needs `body:read`, and
activity, hunger and skipped meals have no scope, so no agent gets them. The
consent page and the privacy policy say what each scope opens: change all three
together.

To try it, run the stack and add the server to an MCP client, for example:

```sh
claude mcp add --transport http gloups http://127.0.0.1:3000/mcp
```

## Keep photos

A photo is stored under `<person>/<meal>/<position>.jpg`, so sending it twice
keeps one copy, and only that person can read it. Its smaller copies sit beside
it and go with it. Removing a meal removes its photos. A photo whose meal never
came to be is left behind:
[`purge-orphan-photos.ts`](scripts/purge-orphan-photos.ts) lists those, and
deletes them with `--apply`. Its first lines say what it needs.

## Load the catalogue

Products come from Open Food Facts. Build a country's catalogue, then load the
French one in `LibraryDb`, the only one the API searches:

```sh
export GLOUPS_CATALOG_DIR=.local/catalog
bun packages/gloups-server/scripts/catalogue/build.ts                # France
bun packages/gloups-server/scripts/catalogue/build.ts --country us
bun packages/gloups-server/scripts/catalogue/load.ts --database <id of LibraryDb> --file .local/catalog/catalog-fr.sqlite.gz
```

A load writes only what changed, the most scanned products first, and stops after
50,000 rows. On the free plan D1 writes 100,000 a day for the whole account,
indexes included. Past them it answers nothing until midnight UTC, so nobody could
sign in. Run it again each day until it says that the database has the whole file.
On Workers Paid, `--rows 10000000` does it at once.

Phones download the built files from `offline/` in the `GloupsCatalog` bucket.
Nothing sends them there yet: upload the catalogue and its list of changes
first, and the `.json` manifest last, since phones read that one first.

## Observe the API

Health data must never reach telemetry. Domain's spans and logs carry the ids of
people, and Effect records full addresses, SQL and prompts, so
[`PrivateTelemetry.ts`](src/Telemetry/PrivateTelemetry.ts) filters where a
signal becomes bytes. It is the only exporter of the Worker and of every Durable
Object: do not add `Axiom.Telemetry`, which filters nothing.

- Spans and log lines keep the attributes of `KEPT_ATTRIBUTES`, and metrics the
  labels of `KEPT_LABELS`. Add a name only if it can never hold a person's data.
- A failure leaves as its kind, without its message. A log line leaves without
  its words.
- A caller cannot choose a trace: each request starts its own.
- Cloudflare's own logs are off, since they keep full addresses.

Production exports to three Axiom datasets, which keep 7 days. A test or a local
run exports only to the collector `GLOUPS_TELEMETRY_URL` names. `/healthz` is not
traced.

`POST /api/telemetry/mobile` takes anonymous events from the app, in a contract
of closed lists with no ids. They are counted, and written to Workers Analytics
Engine (`GloupsMobileEvents`), which keeps them three months. The app's crashes
go to Sentry and never pass through the API.

[`telemetry.test.ts`](test/worker/telemetry.test.ts) sends marked data through a
Worker and checks that none of it comes out.

## Deploy with Alchemy

[`alchemy.run.ts`](../../alchemy.run.ts) declares the Worker and what surrounds
it. Deploy from the root with `bun run deploy -- --stage <stage>`. Each pull
request gets a stage of its own, with empty databases, destroyed when it closes.

In production, the databases and the Worker that holds the journal are protected:
a deploy that would delete them stops. Never rename them, and never undo a
release by reverting it past the change that made them.

`GLOUPS_CUTOVER` says who answers production while its data moves from the
server before this one: the old Workers (`off`, the default there), nobody but
the import (`importing`), or this Worker (`open`).

## Check it

```sh
bun run nx run @gloups/server:test          # unit tests, beside the code
bun run nx run @gloups/server:test:worker   # local workerd, no account needed
bun run nx run @gloups/server:lint
bun run nx run @gloups/server:typecheck
```

Most rules are tested in memory, in the domain. A test goes in `test/worker` when
memory cannot show it: D1, R2, cookies, WebSockets, OAuth, telemetry.
`test:worker` gives Alchemy an empty Cloudflare identity, so a mistake cannot
reach the real account. Run it through that script. The script also loads
[`storage-owner.ts`](test/storage-owner.ts), without which a deploy can lose its
local databases halfway.

Bun's own compiler is not enough here: installing patches TypeScript with
`@effect/tsgo`, which `typecheck` and the type-aware Effect rules of `lint` use.

## Find Effect source and examples

Start with the code here: [`GloupsWorker.ts`](src/GloupsWorker.ts) for the
wiring, [`Photos.ts`](src/Photos/Photos.ts) for a service over a binding, and
[`EdgeLive.ts`](src/Edge/EdgeLive.ts) for endpoints.

`bun run references` clones the source of each framework, at the version
installed, into `.local/references`:

| Look for | In |
| --- | --- |
| Effect, Schema, HTTP, AI | `effect/LLMS.md`, then `effect/packages/effect/test/` |
| Aggregates, views, sagas, hosting on Durable Objects | `alchemy/packages/domain/` |
| Workers, D1, R2 and other resources | `alchemy/packages/cloudflare/` |
| Clients of outside APIs | `distilled/packages/` |
| Sign-in and the OAuth provider | `better-auth/packages/` |

The published source in `node_modules` decides what exists: check there before
using an API. Treat the clones as read-only, and keep imports pointed at the
installed packages.
