# Gloups landing page

This workspace serves the Gloups landing page through Blume's native custom-page
support. `pages/index.astro` owns the `/` route and document shell and composes
the sections in `components/`. `data/landing.ts` holds the shared product chapters
and FAQ entries. Include `scripts/landing.ts` and `styles/landing.css` once in a
page that uses these sections. Keep the section anchors and motion selectors in
sync with the page navigation and client script. Static assets live in
`public/media/`.

`blume.config.ts` owns the site configuration, including the intentionally empty
Markdown collection. `vite.config.ts` owns the workspace tasks. Repository
runbooks under root `docs/` are separate from this app.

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
