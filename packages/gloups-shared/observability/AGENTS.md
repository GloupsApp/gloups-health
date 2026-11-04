# Observability

Group integrations by runtime and keep SDK initialization behind explicit
subpath exports. Keep shared code independent of platform SDKs until
more than one runtime needs it. The package has no root runtime export.

Keep the [public export reference](README.md) aligned with `package.json` and
compiler outputs. Run the affected runtime checks.

## Mobile observability

- Accept configuration from the app. Keep Expo environment reads, route
  mapping, and lifecycle composition in app adapters. Use `@gloups/shared/contracts`
  schemas and allowlists for events and their fields.
- Keep `/mobile` free of native runtime imports. Initialize SDKs through
  `/mobile/telemetry`, `/mobile/crashes`, and `/mobile/posthog`. Preserve
  compiled ESM, declarations, and Metro source conditions. Keep `/mobile/expo`
  and `/mobile/release` usable from source during Expo prebuild.
- Preserve bounded queues, retry windows, loss reporting, and cookie omission.
  Keep reporting failures separate from app outcomes.
- Rebuild crash events from diagnostic fields in JavaScript, Swift, and
  Kotlin. Preserve debug IDs and exact-build symbols. Exclude error text,
  arbitrary context, credentials, and attachments. Android's cached-outbox
  transport can bypass callbacks for attachments. Keep upload credentials
  server-side.
- Rebuild PostHog's final queued envelope after SDK enrichment. Preserve
  per-event UUID identities, static screen labels, memory-only storage,
  and disabled optional capture. Keep `MOBILE_EVENT` on the API path.
- Align SDKs and required direct Expo app dependencies for autolinking.
  Generate native projects and symbols through the existing build steps.

Run `bun run test:mobile:unit` and `bun run mobile:build`. Test plugin and
artifact changes with synthetic clean prebuilds. Verify SDK changes with
real wire output and rebuilt native canaries. See the
[PostHog checks](../../../docs/posthog.md#verify-delivery) and
[crash release procedure](../../../docs/observability.md#mobile-distribution-and-release-artifacts).
