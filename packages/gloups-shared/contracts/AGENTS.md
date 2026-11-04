# Contracts

Edit Zod schemas and the shared password policy in [`src/index.ts`](src/index.ts).
Keep account and Companion feature clients in [`src/client.ts`](src/client.ts).
Keep the [committed OpenAPI document](generated/openapi.json) in sync with
contract changes. Run `bun run contracts:generate` to regenerate the Hey API SDK
from that document. Edit [the generator](tools/generate.ts) for generation
changes. Keep compiled output ignored.

- Use `@gloups/shared/contracts` for schemas and `@gloups/shared/contracts/client` for the
  client. Keep generator and SDK implementation paths private.
- Check every success and error response against its contract at the wrapper
  boundary, including empty or 204 responses. Preserve request IDs for correlation.
- Send the calling Expo client's session cookie with `credentials: "omit"`.
  Keep account and Companion retirement behavior in the consuming app.
- Keep generated code in its own compiler project. Limit the
  `exactOptionalPropertyTypes` exception to that project.

Run `bun run contracts:build`, `bun run typecheck`, and
`bun run contracts:check` on a clean artifact diff.
