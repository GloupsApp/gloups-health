import * as RevenueCat from "@distilled.cloud/revenuecat";
import { deepEqual, isResolved } from "alchemy/Diff";
import * as Provider from "alchemy/Provider";
import { Resource } from "alchemy/Resource";
import { Config, Effect, Layer, Option, Redacted, Stream } from "effect";
import { FetchHttpClient } from "effect/http";

export interface RevenueCatWebhookProps {
  /** RevenueCat project ID (e.g. `proj4cc31214`). */
  projectId: string;
  /** Display name of the webhook integration in RevenueCat. */
  name: string;
  /** Target HTTPS endpoint receiving POST deliveries. */
  url: string;
  /** Optional `Authorization` header value sent on each delivery. */
  authorizationHeader?: Redacted.Redacted<string>;
  /** `null` sends both production and sandbox events. */
  environment?: "production" | "sandbox" | null;
}

export interface RevenueCatWebhookAttributes {
  id: string;
  projectId: string;
  name: string;
  url: string;
  environment: "production" | "sandbox" | null;
  status: string;
}

export type RevenueCatWebhook = Resource<
  "RevenueCat.WebhookIntegration",
  RevenueCatWebhookProps,
  RevenueCatWebhookAttributes,
  never,
  never
>;

/**
 * Declarative Alchemy resource for a RevenueCat v2 webhook integration,
 * backed by `@distilled.cloud/revenuecat`.
 */
export const RevenueCatWebhook = Resource<RevenueCatWebhook>(
  "RevenueCat.WebhookIntegration"
);

const toAttributes = (
  webhook: RevenueCat.WebhookIntegration
): RevenueCatWebhookAttributes => ({
  environment: webhook.environment ?? null,
  id: webhook.id,
  name: webhook.name,
  projectId: webhook.project_id,
  status: webhook.status,
  url: webhook.url,
});

const credentialsLayer = Layer.succeed(
  RevenueCat.Credentials,
  Effect.gen(function* readRevenueCatCredentials() {
    const apiKey = yield* Config.Redacted("REVENUECAT_API_KEY");
    const apiBaseUrl = yield* Config.String("REVENUECAT_API_BASE_URL").pipe(
      Config.withDefault(RevenueCat.DEFAULT_API_BASE_URL)
    );

    return { apiBaseUrl, apiKey };
  }).pipe(Effect.orDie)
);

export const revenueCatProviders = () =>
  Provider.effect(
    RevenueCatWebhook,
    Effect.gen(function* makeRevenueCatWebhookProvider() {
      const create = yield* RevenueCat.createWebhookIntegration;
      const get = yield* RevenueCat.getWebhookIntegration;
      const list = yield* RevenueCat.listWebhookIntegrations;
      const update = yield* RevenueCat.updateWebhookIntegration;
      const del = yield* RevenueCat.deleteWebhookIntegration;

      return {
        delete: Effect.fn(function* deleteWebhook({ output }) {
          yield* del({
            project_id: output.projectId,
            webhook_integration_id: output.id,
          }).pipe(Effect.catchTag("NotFound", () => Effect.void));
        }),
        diff: ({ news, olds, output }) =>
          Effect.sync(() => {
            if (!isResolved(news)) {
              return undefined;
            }

            if (output === undefined) {
              return undefined;
            }

            if (news.projectId !== output.projectId) {
              return { action: "replace" } as const;
            }

            if (
              news.name !== output.name ||
              news.url !== output.url ||
              (news.environment ?? null) !== output.environment ||
              !deepEqual(olds?.authorizationHeader, news.authorizationHeader)
            ) {
              return { action: "update" } as const;
            }

            return undefined;
          }),
        read: Effect.fn(function* readWebhook({ output }) {
          if (output?.id === undefined) {
            return undefined;
          }

          return yield* get({
            project_id: output.projectId,
            webhook_integration_id: output.id,
          }).pipe(
            Effect.map(toAttributes),
            Effect.catchTag("NotFound", () => Effect.succeed(undefined))
          );
        }),
        reconcile: Effect.fn(function* reconcileWebhook({ news, output }) {
          const authHeader =
            news.authorizationHeader !== undefined &&
            Redacted.value(news.authorizationHeader) !== ""
              ? news.authorizationHeader
              : null;

          if (output !== undefined) {
            const updated = yield* update({
              authorization_header: authHeader,
              environment: news.environment ?? null,
              name: news.name,
              project_id: news.projectId,
              url: news.url,
              webhook_integration_id: output.id,
            });

            return toAttributes(updated);
          }

          // Every page: a project with many integrations would otherwise get a twin.
          const existing = yield* list
            .items({ project_id: news.projectId })
            .pipe(
              Stream.filter((item) => item.name === news.name),
              Stream.runHead
            );

          if (Option.isSome(existing)) {
            const updated = yield* update({
              authorization_header: authHeader,
              environment: news.environment ?? null,
              name: news.name,
              project_id: news.projectId,
              url: news.url,
              webhook_integration_id: existing.value.id,
            });

            return toAttributes(updated);
          }

          const created = yield* create({
            authorization_header: authHeader,
            environment: news.environment ?? null,
            name: news.name,
            project_id: news.projectId,
            url: news.url,
          });

          return toAttributes(created);
        }),
        stables: ["id", "projectId"],
      };
    })
  ).pipe(
    Layer.provide(Layer.mergeAll(FetchHttpClient.layer, credentialsLayer))
  );
