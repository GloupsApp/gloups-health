import path from "node:path";

import * as Axiom from "@alchemy.run/axiom";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as GitHub from "@alchemy.run/github";
import * as Neon from "@alchemy.run/neon";
import * as Alchemy from "alchemy";
import { adopt } from "alchemy/AdoptPolicy";
import * as Output from "alchemy/Output";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import { Config, Effect, Layer, Redacted } from "effect";

import { EU_PLACEMENT } from "./packages/gloups-server/src/infra/resources";
import Api from "./packages/gloups-server/src/worker";
import {
  revenueCatProviders,
  RevenueCatWebhook,
} from "./stacks/revenuecat-webhook";

const GITHUB_OWNER = "GloupsApp";
const GITHUB_REPOSITORY = "gloups-health";

export default Alchemy.Stack(
  "Gloups",
  {
    providers: Layer.mergeAll(
      Cloudflare.providers(),
      Neon.providers(),
      Axiom.providers(),
      GitHub.providers(),
      revenueCatProviders()
    ),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deployGloups() {
    const { stage } = yield* Alchemy.Stack;
    const prod = stage === "prod";

    // Adopt the existing gloups.app zone in production so custom domains and
    // redirects converge cleanly; zones retain on removal by default.
    if (prod) {
      yield* Cloudflare.Zone.Zone("GloupsZone", {
        name: "gloups.app",
      }).pipe(adopt(true));
    }

    // Production's API and web app outlive their declarations: a deploy that
    // drops them forgets them, and they keep serving.
    const api = yield* Api.pipe(RemovalPolicy.retain(prod));

    const revenueCatProjectId = yield* Config.String(
      "REVENUECAT_PROJECT_ID"
    ).pipe(Config.withDefault(""));

    if (revenueCatProjectId !== "") {
      const webhookSecret = yield* Config.Redacted(
        "REVENUECAT_WEBHOOK_SECRET"
      ).pipe(Config.withDefault(Redacted.make("")));
      // Production refuses unsigned webhooks, so a missing secret would drop every purchase.
      if (prod && Redacted.value(webhookSecret) === "") {
        return yield* Effect.die(
          new Error(
            "REVENUECAT_WEBHOOK_SECRET must be set to deploy the production billing webhook"
          )
        );
      }

      yield* RevenueCatWebhook("GloupsBillingWebhook", {
        authorizationHeader: webhookSecret,
        environment: prod ? null : "sandbox",
        name: prod ? "Gloups billing" : `Gloups billing (${stage})`,
        projectId: revenueCatProjectId,
        url: Output.interpolate`${api.url}/billing/webhook`,
      }).pipe(adopt(prod), RemovalPolicy.retain(prod));
    }

    const socialProviders = yield* Config.String("GLOUPS_SOCIAL").pipe(
      Config.withDefault("")
    );

    const webProps = {
      env: {
        VITE_GLOUPS_API_URL: api.url.as<string>(),
        VITE_GLOUPS_SOCIAL: socialProviders,
      },
      // Request logs keep full addresses, and OAuth puts signed requests in them.
      observability: { enabled: false },
      placement: EU_PLACEMENT,
      rootDir: path.resolve(import.meta.dirname, "packages/gloups-web"),
    };

    const web = yield* Cloudflare.Website.EffectUI(
      "GloupsWeb",
      prod
        ? {
            ...webProps,
            domain: "my.gloups.app",
            workersDev: false,
          }
        : {
            ...webProps,
            dev: {
              host: "127.0.0.1",
              port: 3001,
              strictPort: true,
            },
          }
    ).pipe(RemovalPolicy.retain(prod));

    const frontProps = {
      assets: {
        htmlHandling: "drop-trailing-slash" as const,
        notFoundHandling: "404-page" as const,
      },
      placement: EU_PLACEMENT,
      rootDir: path.resolve(import.meta.dirname, "packages/gloups-front"),
    };

    const front = yield* Cloudflare.Website.Astro(
      "GloupsFront",
      prod
        ? {
            ...frontProps,
            domain: {
              name: "gloups.app",
              redirects: ["www.gloups.app"],
            },
            workersDev: false,
          }
        : {
            ...frontProps,
            dev: {
              host: "127.0.0.1",
              port: 4321,
              strictPort: true,
            },
          }
    );

    const pullRequest = process.env["PULL_REQUEST"];

    if (pullRequest !== undefined && pullRequest !== "") {
      const commit = process.env["GITHUB_SHA"]?.slice(0, 7) ?? "unknown";
      yield* GitHub.Comment("preview-comment", {
        body: Output.interpolate`## Preview Deployed

| Service | URL |
| --- | --- |
| API | ${api.url} |
| Web (\`my.gloups.app\`) | ${web.url} |
| Landing (\`gloups.app\`) | ${front.url} |

Built from commit \`${commit}\`.`,
        issueNumber: Number(pullRequest),
        owner: GITHUB_OWNER,
        repository: GITHUB_REPOSITORY,
      });
    }

    return {
      apiUrl: api.url.as<string>(),
      frontUrl: front.url.as<string>(),
      webUrl: web.url.as<string>(),
    };
  })
);
