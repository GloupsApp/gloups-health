import { Effect, Schema } from "effect";
import { Query } from "effect/ui";

import { authClient } from "../auth-client";
import { authRefused, AuthRefusedSchema } from "../messages";
import type { PublicClient } from "./shared";
import { callAuth, PublicClientSchema } from "./shared";

/** What an agent says about itself, shown before anyone lets it in. */
export class GetPublicClient extends Query.Service<GetPublicClient>()(
  "gloups/GetPublicClient",
  {
    args: { clientId: Schema.String },
    error: AuthRefusedSchema,
    staleTime: "1 minute",
    success: PublicClientSchema,
  }
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ clientId }) =>
      callAuth(() =>
        authClient.$fetch<PublicClient>("/oauth2/public-client", {
          method: "GET",
          query: { client_id: clientId },
        })
      ).pipe(
        Effect.filterOrFail(
          (data): data is PublicClient => data !== null,
          () => authRefused("UNKNOWN")
        )
      )
    )
  );
}
