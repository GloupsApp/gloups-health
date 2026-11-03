# Shared packages

Use public workspace exports and declare consumers with `workspace:*`.
Keep app-specific state, aliases, output paths, and framework exceptions in
the consuming workspace.

| Package                                   | Guide                                     |
| ----------------------------------------- | ----------------------------------------- |
| Contracts and generated SDK               | [Contracts](contracts/AGENTS.md)          |
| Expo UI and theme tokens                  | [UI](ui/AGENTS.md)                        |
| Telemetry, crash privacy, release tooling | [Observability](observability/AGENTS.md)  |
| Strict compiler presets                   | [TypeScript](typescript-config/README.md) |
| Lint and format profiles                  | [Ultracite](ultracite-config/README.md)   |

When changing a compiler or lint preset, preserve the strict baseline and
run affected consumer builds and tests along with the root checks. Add a
[Changeset](../.changeset/README.md) for a meaningful package change.
