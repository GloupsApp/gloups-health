# Gloups web

The person's own space at `my.gloups.app`. It holds the web sign-in and the
consent page that AI agents send people to when they connect to Gloups. It will
grow into the dashboard.

It is a native [Effect UI](https://ui.effect.website) app (`effect/ui` and
`effect/ui/html`) built with Vite and Tailwind CSS v4, deployed to Cloudflare
Workers through `Cloudflare.Website.EffectUI` in [`alchemy.run.ts`](../../alchemy.run.ts).
The API's [Connect agents](../gloups-server/README.md#connect-agents) section
describes the flow these pages are part of.

```sh
cp packages/gloups-web/.env.example packages/gloups-web/.env.local
nx run @gloups/web:dev        # http://localhost:3001
nx run @gloups/web:typecheck
nx run @gloups/web:build
```

Run the API with `GLOUPS_WEB_URL=http://localhost:3001` so it trusts this origin
and sends agents here.

## Configuration

| Variable              | Meaning                                                             |
| --------------------- | ------------------------------------------------------------------- |
| `VITE_GLOUPS_API_URL` | Where the browser reaches the API, such as `https://api.gloups.app` |
| `VITE_GLOUPS_SOCIAL`  | Social sign-ins to offer, comma-separated: `google`, `apple`        |

Vite inlines `VITE_` values into the client bundle at build time. In Alchemy,
`alchemy.run.ts` wires `VITE_GLOUPS_API_URL` directly from the API Worker's
deployed URL output. List a social provider only once the API has its web
credentials.

## Layout

- [`src/routes.ts`](src/routes.ts) declares the typed `Route.union`.
- [`src/app.ts`](src/app.ts) renders the shell and matches each route.
- [`src/pages/home-page.ts`](src/pages/home-page.ts) renders `/`.
- [`src/pages/sign-in-page.ts`](src/pages/sign-in-page.ts) signs people in or
  makes their account. When an agent sent them, the API takes them on to
  consent.
- [`src/pages/consent-page.ts`](src/pages/consent-page.ts) shows the agent and
  the scopes it asks for. The person can untick any of them before allowing it.
- [`src/pages/agents-page.ts`](src/pages/agents-page.ts) lists the agents the
  person connected and disconnects one at once.
- `src/lib/api/` holds the Effect UI queries and commands.
- [`src/components/ui.ts`](src/components/ui.ts) holds reusable Effect UI view
  functions.
- [`src/entry.server.ts`](src/entry.server.ts) serves SSR routes and attaches
  the framing and security headers.

## Colors

The theme is `@gloups/ui/web-theme.css`, written from the app's tokens by
`bun run --filter @gloups/ui theme:web`. Change colors in
[`tokens.ts`](../gloups-ui/src/tokens.ts), never in this package. A test in
`gloups-ui` fails until the CSS matches the tokens.

## Deploy

`HtmlServerVite.plugin` prerenders `/` and emits the Worker server handler to
`dist/server` alongside client assets in `dist/client`. `alchemy.run.ts` deploys
both to Cloudflare Workers at `my.gloups.app`. Every response sends
`X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`,
so no other site can frame sign-in or consent.
