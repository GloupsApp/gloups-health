# Gloups web

The person's own space at `my.gloups.app`. It holds the web sign-in and the
consent page that AI agents send people to when they connect to Gloups. It will
grow into the dashboard.

It is a Next.js app with [shadcn/ui](https://ui.shadcn.com) components on
Tailwind CSS v4, and `@effect/atom-react` for state. The API's
[Connect agents](../gloups-server/README.md#connect-agents) section describes
the flow these pages are part of.

```sh
cp packages/gloups-web/.env.example packages/gloups-web/.env.local
nx run gloups-web:dev        # http://localhost:3001
nx run gloups-web:typecheck
nx run gloups-web:build
```

Run the API with `GLOUPS_WEB_URL=http://localhost:3001` so it trusts this origin
and sends agents here.

## Configuration

| Variable                     | Meaning                                                             |
| ---------------------------- | ------------------------------------------------------------------- |
| `NEXT_PUBLIC_GLOUPS_API_URL` | Where the browser reaches the API, such as `https://api.gloups.app` |
| `NEXT_PUBLIC_GLOUPS_SOCIAL`  | Social sign-ins to offer, comma-separated: `google`, `apple`        |

Next.js writes `NEXT_PUBLIC_` values into the build, so set them before
`next build`. List a social provider only once the API has its web credentials.

## Layout

- [`src/app/sign-in`](src/app/sign-in) signs people in or makes their account.
  When an agent sent them, the API takes them on to consent.
- [`src/app/consent`](src/app/consent) shows the agent and the scopes it asks for.
  The person can untick any of them before allowing it.
- [`src/app/agents`](src/app/agents) lists the agents the person connected and
  disconnects one at once. Signing in with no agent waiting lands here.
- [`src/lib/atoms.ts`](src/lib/atoms.ts) holds the calls to the API as atoms.
- [`src/components/ui`](src/components/ui) holds the shadcn/ui components.
  Add more with the shadcn CLI, which reads [`components.json`](components.json).

## Colors

The theme is `@gloups/ui/web-theme.css`, written from the app's tokens by
`bun run --filter @gloups/ui theme:web`. Change colors in
[`tokens.ts`](../gloups-ui/src/tokens.ts), never in this package. A test in
`gloups-ui` fails until the CSS matches the tokens.

## Deploy

`next build` writes a standalone server to `.next/standalone`. It runs with
`node server.js` behind the reverse proxy. Every page sends
`frame-ancestors 'none'`, so no other site can frame sign-in or consent.
