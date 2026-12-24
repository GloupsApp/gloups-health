import * as Cloudflare from "@alchemy.run/cloudflare";
import * as GitHub from "@alchemy.run/github";
import * as Alchemy from "alchemy";
import { Effect, Layer, Redacted } from "effect";

const GITHUB_OWNER = "GloupsApp";
const GITHUB_REPOSITORY = "gloups-health";

/**
 * One-shot bootstrap stack deployed from a maintainer workstation with the
 * `admin` profile:
 *
 *   bun alchemy deploy --config stacks/github.ts --profile admin
 *
 * Signing in through the browser is not enough: Cloudflare lets only an API token
 * that may create tokens do so.
 *
 * Mints a least-privilege Cloudflare API token scoped to what Gloups deploys
 * and stores it alongside the Cloudflare account ID as GitHub Actions secrets.
 */
export default Alchemy.Stack(
  "GloupsGitHub",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), GitHub.providers()),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deployGitHubSecrets() {
    const { accountId } = yield* yield* Cloudflare.CloudflareEnvironment;

    const apiToken = yield* Cloudflare.ApiToken.AccountApiToken("CIToken", {
      accountId,
      policies: [
        {
          effect: "allow",
          permissionGroups: [
            "Workers Scripts Write",
            "Workers R2 Storage Write",
            "Workers KV Storage Write",
            "D1 Write",
            "Workers Observability Write",
            "Workers Tail Read",
            "Hyperdrive Write",
            "Images Write",
            "Secrets Store Write",
            "Account Settings Write",
          ],
          resources: {
            [`com.cloudflare.api.account.${accountId}`]: "*",
          },
        },
        {
          effect: "allow",
          permissionGroups: [
            "Zone Read",
            "Zone Settings Write",
            "DNS Write",
            "Workers Routes Write",
            "Dynamic URL Redirects Write",
          ],
          resources: {
            "com.cloudflare.api.account.zone.*": "*",
          },
        },
      ],
    });

    yield* GitHub.Secret("cf-api-token", {
      name: "CLOUDFLARE_API_TOKEN",
      owner: GITHUB_OWNER,
      repository: GITHUB_REPOSITORY,
      value: apiToken.value,
    });

    yield* GitHub.Secret("cf-account-id", {
      name: "CLOUDFLARE_ACCOUNT_ID",
      owner: GITHUB_OWNER,
      repository: GITHUB_REPOSITORY,
      value: Redacted.make(accountId),
    });

    return {
      accountId,
      tokenId: apiToken.tokenId,
    };
  })
);
