# Gloups landing page

This workspace serves the Gloups landing page through Blume's native custom-page
support. `pages/index.astro` owns the `/` route and document shell;
`scripts/landing.ts` supplies interactions, `styles/landing.css` supplies styles,
and `public/media/` holds static assets. `blume.config.ts` owns the site
configuration, including the intentionally empty Markdown collection;
`vite.config.ts` owns its tasks. Repository runbooks under root `docs/` are separate
from this app.

Run commands from the repository root:

- `bun run docs:dev` starts development.
- `bun run docs:build` builds the site.
- `bun run docs:preview` previews a built site.
- `bun run --filter @gloups/docs typecheck` checks configuration, client TypeScript,
  and Astro pages.
- `bun run --cwd apps/docs blume check --strict` checks Astro pages and content diagnostics.

Use `--isolated` with `blume check` while the development server is running.
Static builds write to `apps/docs/dist/`.

Keep the build uncached: Blume preview needs a generated dependency symlink
that the task cache does not restore.
