# Observability

This workspace groups observability code by runtime. Keep platform-specific SDK
initialization behind explicit exports. Shared configuration must stay independent
of platform SDK imports and have concrete consumers before it is extracted.
The package has no root runtime export.

## Runtime guidance

- [Mobile](mobile/AGENTS.md): first-party telemetry, PostHog screens, crash
  privacy, Expo integration and release artifacts.

Use the package's public exports at consumer boundaries. Keep platform source,
compiler outputs and export conditions aligned when changing its layout.
Run `bun run typecheck` and `bun run check` from the repository root, plus the
behavior and build checks in each affected runtime guide.
