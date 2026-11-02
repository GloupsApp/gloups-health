---
"@gloups/observability": patch
---

Rename the workspace to `@gloups/observability` and expose mobile integrations under `/mobile`, including anonymous screen analytics at `/mobile/posthog`. Keep SDK configuration validation, privacy filtering and delivery in `mobile/posthog`; consuming apps supply build configuration and static route mapping through their own adapters.
