# Gloups web

The person's own space at `my.gloups.app`. It holds the web sign-in, the consent
page that AI agents send people to when they connect to Gloups, and the list of
connected assistants. It will grow into the dashboard.

It is an [Effect UI](https://ui.effect.website) app (`effect/ui` and
`effect/ui/html`) built with Vite and Tailwind CSS v4. It renders in the browser
only: the pages show nothing the server could know, and a form that exists only
once its script runs cannot put a password in the address. The API's
[Connect agents](../gloups-server/README.md#connect-agents) section describes
the flow these pages are part of.

## Run it

From the repository root, start the API, this site and the landing page in local
`workerd`. It needs no Cloudflare account, only `BETTER_AUTH_SECRET` in `.env`,
as [`.env.example`](../gloups-server/.env.example) of the API says:

```sh
bun run dev        # then open http://127.0.0.1:3001
```

Open that exact address, not the `localhost` one that is printed. To the browser
and the API, `localhost` is another site, and signing in there is refused.

With an API already running elsewhere, run the site alone. Vite forwards `/api`
to `VITE_GLOUPS_API_URL`, so the browser sees one origin as it does in
production. That API must trust this one, with
`GLOUPS_WEB_URL=http://127.0.0.1:3001`.

```sh
cp packages/gloups-web/.env.example packages/gloups-web/.env.local
nx run @gloups/web:dev
```

| Variable              | Meaning                                                      |
| --------------------- | ------------------------------------------------------------ |
| `VITE_GLOUPS_API_URL` | Where the API is. People are shown its `/mcp`, for an agent  |
| `VITE_GLOUPS_SOCIAL`  | Social sign-ins to offer, comma-separated: `google`, `apple` |

Vite writes `VITE_` values into the client bundle at build time. List a social
provider only once the API has its web credentials.

## Test it

```sh
nx run @gloups/web:test
nx run @gloups/web:typecheck
nx run @gloups/web:lint
nx run @gloups/web:build
```

The tests run without a browser, under `bun test`:

- A **Scene** beside each page (`*.scene.test.ts`) checks what the page shows and
  sends, each refusal, and where the focus goes. It answers Commands by hand.
- A **Play** ([`src/app.play.test.ts`](src/app.play.test.ts)) runs the whole site
  over a sign-in and an API in memory, with the API's real encoding.
- [`src/headers.test.ts`](src/headers.test.ts) checks the content security
  policy against the installed Effect.

No test here reads the stylesheet, the security headers in action or a real
browser's focus. After changing any of them, go through the pages in a browser at
1280 and 390 px, light and dark. The development server does not send
`public/_headers`: check those on a preview.

A page is exported twice: `SignInPageNoDeps` for a Scene, and `SignInPage` with
its Layers.

## Open the devtools

Either way of running it also starts the Effect UI devtools, and prints their
address, `http://127.0.0.1:4774`, where every message, state and Command shows.
Agents connect to `http://127.0.0.1:4774/mcp`. If another worktree already holds
that port, the plugin says so and the site runs without them. Passwords are
`Redacted` everywhere, so the devtools never show one.

## Layout

Folders follow the Effect UI guide "Organizing an Effect UI app", in
`.local/references/effect/ai-docs/src/90_ui/02_composition` after
`bun run references`. Imports across folders use `#`, such as `#components/ui`.

- [`src/main.ts`](src/main.ts) mounts the app, with the router and the HTTP
  client only. [`src/app.ts`](src/app.ts) picks the page and provides the rest.
- [`src/worker.ts`](src/worker.ts) is what Cloudflare runs: it hands `/api/` to
  the API and answers anything else with the built files.
- [`src/domain/`](src/domain) holds the permissions' wording, and the refusals'.
- [`src/session/services/web-auth.ts`](src/session/services/web-auth.ts) is
  Better Auth's browser client as a service.
- [`src/agents/`](src/agents) reads and disconnects assistants through
  `EdgeApi`, the API's own definition in `@gloups/contracts`. The query and the
  Command are derived from it, so there is no second schema to keep in step.
- [`src/pages/`](src/pages) has one file per route, each with its Commands.

## Change a color

The theme is `@gloups/ui/web-theme.css`. Change the `web` palette in
[`tokens.ts`](../gloups-ui/src/tokens.ts), never in this package, then run
`bun run --filter @gloups/ui themes`. A test in `gloups-ui` fails until the CSS
matches the tokens, and when a text no longer reads well on its background. The
muted text color is meant for cards: on the bare page it is too faint.

## Deploy

[`alchemy.run.ts`](../../alchemy.run.ts) deploys `dist` and the Worker to
Cloudflare. [`public/_headers`](public/_headers) sends the security headers with
every file. Answers under `/api` carry the API's own.

The policy allows no inline script, no inline style and no other origin. The one
hash in it is for the `style` attribute with which Effect UI's router hides its
screen reader region. When an Effect upgrade changes that string,
`headers.test.ts` fails: put the new hash in `_headers`.
