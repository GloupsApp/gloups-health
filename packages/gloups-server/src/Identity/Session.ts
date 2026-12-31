import * as Domain from '@alchemy.run/domain';
import { SignedIn, SignedInPerson, SignedOut } from '@gloups/contracts';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Session, Unauthorized } from '@gloups/domain/Session.middleware';
import { Clock, Duration, Effect, Layer, Option } from 'effect';
import { HttpServerRequest } from 'effect/http';
import { Auth } from './Auth.ts';

/** How long an open screen keeps following after its session ended elsewhere. */
const VERDICT = Duration.minutes(15);

/** Signs in the calls and live reads of the domain's Api, and judges an open read again this often. */
export const sessionLive = (verdict: Duration.Input) =>
  Layer.effect(
  Session,
  Effect.gen(function* () {
    const auth = yield* Auth;
    return Effect.fn('Session')(function* (effect, { headers }) {
      const person = yield* auth.caller({
        authorization: headers.authorization,
        // `headers` also holds what the message says of itself, which is where the
        // phone puts its token. Only the request tells where a cookie comes from.
        request: yield* Effect.serviceOption(HttpServerRequest.HttpServerRequest),
      });
      if (Option.isNone(person)) return yield* Unauthorized.make();
      yield* Domain.setExpiry((yield* Clock.currentTimeMillis) + Duration.toMillis(verdict));
      return yield* Effect.provideService(effect, CurrentPerson, { personId: person.value });
    });
  }),
);

export const SessionLive = sessionLive(VERDICT);

/** The same check, for the endpoints beside the domain's. */
export const SignedInLive = Layer.effect(
  SignedIn,
  Effect.gen(function* () {
    const auth = yield* Auth;
    return Effect.fn('SignedIn')(function* (effect) {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const person = yield* auth.caller({
        authorization: request.headers.authorization,
        request: Option.some(request),
      });
      if (Option.isNone(person)) return yield* SignedOut.make();
      return yield* Effect.provideService(effect, SignedInPerson, { personId: person.value });
    });
  }),
);
