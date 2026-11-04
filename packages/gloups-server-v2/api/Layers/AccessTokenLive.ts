import { Effect, Layer, Redacted, Schema } from "effect";
import jwt from "jsonwebtoken";

import { UserId } from "../../core/auth/UserId";
import { Accounts } from "../../persistence/Services/Accounts";
import { AccessToken, CurrentUser } from "../Definitions/AccessToken";
import { unauthorized } from "../Definitions/ApiErrors";
import { handleStorageFailure } from "./StorageFailures";

const decodeClaims = Schema.decodeUnknownEffect(Schema.Struct({ sub: UserId }));
const invalidToken = unauthorized("invalid_access_token");

export function accessTokenLive(secret: Redacted.Redacted<string>) {
  return Layer.effect(
    AccessToken,
    Effect.gen(function* () {
      const accounts = yield* Accounts;

      return AccessToken.of({
        bearer: (handler, { credential }) =>
          Effect.gen(function* bearer() {
            const token = Redacted.value(credential);

            if (token.length === 0) {
              return yield* Effect.fail(unauthorized("missing_access_token"));
            }

            const payload = yield* Effect.try({
              catch: () => invalidToken,
              try: () =>
                jwt.verify(token, Redacted.value(secret), {
                  algorithms: ["HS256"],
                }),
            });

            const { sub } = yield* decodeClaims(payload).pipe(
              Effect.mapError(() => invalidToken)
            );

            if (!(yield* accounts.exists(sub).pipe(handleStorageFailure))) {
              return yield* Effect.fail(unauthorized("user_no_longer_exists"));
            }

            return yield* Effect.provideService(handler, CurrentUser, sub);
          }),
      });
    })
  );
}
