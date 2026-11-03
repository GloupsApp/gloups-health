# Changesets

Run `bun run changeset` for a meaningful shared-package change. Select
the affected packages and describe what changes for consumers. Use the
issue and your change as the source.

Run `bun run changeset:status` to inspect the pending plan. When preparing
a release, run `bun run version-packages` to update versions, changelogs, and
internal dependency ranges. Reinstall with the pinned Bun version and
commit version changes separately. Keep internal dependencies on `workspace:*`.

All workspaces are private. The release workflow versions packages without
publishing to npm or creating Git tags for them.
