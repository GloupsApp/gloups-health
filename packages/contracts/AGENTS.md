# Contracts

`src/index.ts` owns runtime Zod schemas and the shared password policy.
`src/client.ts` owns the account client boundary. `tools/generate.ts` derives
OpenAPI and the Hey API SDK from the authored contract.

## Generation and boundaries

- Edit the schemas/generator, then regenerate `generated/openapi.json` and
  `generated/client/`; commit the resulting artifacts. Do not hand-edit them.
- `dist/` and `generated/dist/` are compiler output.
- Preserve runtime validation of every successful and error response in the
  owned wrapper, including empty/204 results that generated validators may skip.
- Session cookies come from the caller's Better Auth Expo client with
  `credentials: "omit"`; the wrapper must not rely on a platform cookie jar.
- Keep generated runtime code in its own compiler project. Its
  `exactOptionalPropertyTypes` exception does not apply to authored code.
- Keep the root schema export and `@gloups/contracts/client` export usable by
  consumers; do not expose generator or generated implementation paths.

## Commands and verification

Run from the repository root:

- `bun run contracts:generate` regenerates checked-in OpenAPI and SDK artifacts.
- `bun run contracts:check` regenerates and checks for unstaged artifact drift.
- `bun run contracts:build` checks and compiles the package.
- `bun run typecheck` checks consumers against changed contracts.

For API contract or client behavior changes, run `bun run test:api`; changes to
native session handling also need `bun run test:mobile:unit` and the relevant
native acceptance journeys. See root [verification](../../README.md#verify).
