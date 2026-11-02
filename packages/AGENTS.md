# Shared packages

Use workspace package exports at consumer boundaries; do not import another
workspace's source or generated internals. Declare internal dependencies with
`workspace:*`. All current packages are private.

## Package-specific guidance

- [Contracts](contracts/AGENTS.md): schemas, generated SDK, and runtime client.
- [UI](ui/AGENTS.md): presentation primitives and theme tokens.
- [Observability](observability/AGENTS.md): platform integrations, mobile
  telemetry, crash privacy and release artifact tools.
- [TypeScript configuration](typescript-config/README.md): compiler presets.
- [Ultracite configuration](ultracite-config/README.md): lint/format profiles.

## Configuration and verification

Keep reusable compiler/lint configuration in its owning configuration package.
Consumers declare a `workspace:*` development dependency and extend the public
preset. Keep application aliases, includes, output directories, and local
framework exceptions in the consumer. Preserve the strict compiler baseline.

Run `bun run typecheck` and `bun run check` from the repository root after
configuration changes, plus affected consumer builds/tests. Keep Vite+ checks
and the real ESLint framework checks in the validation flow.

For a meaningful shared-package change, add a Changeset following
[the release instructions](../.changeset/README.md). Configuration packages use
the same workflow as contracts and UI. Version changes are a separate step;
the current private-package workflow does not publish to npm.
