# Documentation app

This workspace uses Blume. `blume.config.ts` owns the site configuration;
`vite.config.ts` owns its tasks. Repository runbooks under root `docs/` are
separate from this app.

Run commands from the repository root:

- `bun run docs:dev` starts development.
- `bun run docs:build` builds the site.
- `bun run docs:preview` previews a built site.
- `bun run --filter @gloups/docs typecheck` checks configuration.

Keep the build uncached: Blume preview needs a generated dependency symlink
that the task cache does not restore. The content directory is currently
absent; account for this scaffold state when assessing build failures.
