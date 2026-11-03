# Update dependencies

Use the repository's pinned [Bun](../.bun-version) and
[Node](../apps/api/.node-version) versions. Keep package versions exact,
commit `bun.lock`, and retain full GitHub Action SHAs and Docker image
digests.

## Check an update

1. Update the manifest and lockfile. Run `bun install --frozen-lockfile`
   to confirm the lockfile installs cleanly.
2. For Expo, React, or React Native updates, check peers in the shared
   packages and run `CI=true bunx expo install --check` in `apps/mobile`.
   Rebuild iOS and Android after native dependency changes and run the
   affected [acceptance journeys](../e2e/AGENTS.md).
3. Keep Vite+ and the root Vite alias and Vitest overrides compatible.
   Keep Bun and Node pins aligned across workflows, manifests, and
   [the API image](../apps/api/Dockerfile). For PostgreSQL updates,
   check [`check-image.sh`](../apps/api/check-image.sh) as well as Compose.
4. Run `bun run test:dependencies` for override changes. Run the affected
   builds and tests and record any [Changeset](../.changeset/README.md).

## Triage security findings

[Dependabot](../.github/dependabot.yml) opens scheduled version updates.
The [security workflow](../.github/workflows/dependency-security.yml)
audits the Bun lockfile and runs GitHub dependency review. Reproduce the
high and critical audit gate with `bun audit --audit-level=high`.
Use `bun audit` to see all severities. Both commands need the registry
advisory service.

Review failed audits and
[Dependabot alerts](https://github.com/GloupsApp/gloups-health/security/dependabot).
Handle critical findings first, then high findings before routine updates.
Upgrade the affected dependency or the parent that requires a vulnerable
transitive version. Record impact and remediation in the update PR.
If the vulnerable release is deployed, assess exposure and deploy the
tested fix. Review external contributor workflow changes before approving
a run, since the workflow controls runner selection.

## Retire security overrides

Read the root [`overrides`](../package.json) before changing the lockfile.
Parent-scoped rules patch affected dependency trees while preserving other
versions of js-yaml, path-to-regexp, and esbuild. Bun's scoped rules require
the repository's pinned installer and lockfile format 3, including in
Docker. Remove an override once every affected parent resolves a safe
version, then rerun the audit and relevant tests.

The `deepmerge` alias uses `@stackline/deepmerge` to fix prototype
poisoning. Keep it until a verified safe replacement passes
`bun run test:dependencies` against its real consumers. The regression
includes malicious merge inputs and existing options.
[Advisory](https://github.com/advisories/GHSA-gcqx-w48m-w2h4).
