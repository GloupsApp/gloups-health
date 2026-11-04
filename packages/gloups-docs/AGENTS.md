# Blume landing page

Use Blume's custom Astro pages. Edit [`pages/index.astro`](pages/index.astro)
for the `/` route and its document shell. Put sections in `components/`,
product chapters and FAQ data in [`data/landing.ts`](data/landing.ts), and
static assets in `public/media/`. Record asset sources in
[media credits](public/media/SOURCES.md).

Load [`landing.ts`](scripts/landing.ts) and [`landing.css`](styles/landing.css)
once per page. Update navigation anchors and motion selectors together. Keep
the Markdown collection empty unless adding published content is part of the
task. Internal runbooks live in the repository's `docs/` directory.

Run `bun run docs:dev` to edit locally, `bun run docs:build` to run strict
checks and build, and `bun run docs:preview` to inspect `packages/gloups-docs/dist/`.
For diagnostics alone, run
`bun run --cwd packages/gloups-docs blume check --strict --isolated`.
Keep the build uncached so Blume regenerates the dependency symlink that
preview needs. See the [Blume CLI](https://useblume.dev/docs/cli).
