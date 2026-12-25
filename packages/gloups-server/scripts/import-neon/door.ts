import * as Domain from '@alchemy.run/domain';
import { AccountDirectory } from '@gloups/domain/AccountDirectory.external';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import type { PersonId } from '@gloups/domain/Person.id';
import { PhotoStore } from '@gloups/domain/PhotoStore.external';
import { Session } from '@gloups/domain/Session.middleware';
import { SilentModel } from '@gloups/domain/testing/silence';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import { Array as Arr, Effect, Layer, type Redacted, type Scope } from 'effect';
import { Digest } from 'effect/crypto';
import { Headers } from 'effect/http';
import { HttpApiClient } from 'effect/http-api';
import { RpcMiddleware } from 'effect/rpc';
import { CutoverApi, CutoverJournal, JOURNAL_PATH, PERSON_HEADER } from '../../src/Cutover/CutoverApi.ts';
import { bringer, type History, type Outcome } from '../../src/Cutover/histories.ts';
import { ownerClient } from '../owner-client.ts';
import type { PersonToMove } from './people.ts';

type Journal = Effect.Success<typeof CutoverJournal.client>;

/** The journal of one person, wherever it is hosted. */
export interface Door {
  readonly bring: (sent: {
    readonly write: boolean;
    readonly histories: readonly History[];
  }) => Effect.Effect<readonly Outcome[]>;
  readonly journal: Journal;
}

/** The new API, while it is importing. */
export const remoteApi = Effect.fnUntraced(function* (input: {
  readonly origin: string;
  readonly secret: Redacted.Redacted;
}) {
  const { origin, secret } = input;
  const http = yield* secret.pipe(ownerClient, Layer.build);
  const api = yield* HttpApiClient.make(CutoverApi, { baseUrl: origin }).pipe(Effect.provideContext(http));

  const doorOf = Effect.fnUntraced(function* (person: PersonId): Effect.fn.Return<Door, never, Scope.Scope> {
    const named = RpcMiddleware.layerClient(Session, ({ next, request }) =>
      next({ ...request, headers: Headers.set(request.headers, PERSON_HEADER, person) }),
    );
    const protocol = Domain.protocolHttp(new URL(JOURNAL_PATH, origin).href);
    const over = yield* protocol.pipe(Layer.merge(named), Layer.build, Effect.provideContext(http));
    const journal = yield* CutoverJournal.client.pipe(Effect.provideContext(over));
    return { journal, bring: (payload) => Effect.orDie(api.journal.bring({ payload })) };
  });
  return { api, doorOf };
});

/** The new journal in the memory of this process, empty, for one person: a rehearsal that nothing outside hears of. */
export const rehearsal = Effect.fnUntraced(function* (person: PersonToMove): Effect.fn.Return<Door, never, Scope.Scope> {
  const outside = Layer.mergeAll(
    SilentModel,
    PhotoStore.toLayer(
      Effect.succeed({ read: () => Effect.succeed(null), remove: () => Effect.void, removeAll: () => Effect.void }),
    ),
    AccountDirectory.toLayer(
      Effect.succeed({
        email: () => Effect.succeed(person.email),
        signInWays: () => Effect.succeed(Arr.map(person.signIn, ({ providerId }) => String(providerId))),
        exists: () => Effect.succeed(true),
        remove: () => Effect.void,
      }),
    ),
  );
  const asThem = Layer.mergeAll(
    Layer.succeed(Session, (effect) => Effect.provideService(effect, CurrentPerson, { personId: person.id })),
    Layer.succeed(Throttle, (effect) => effect),
    Digest.layerWebCrypto,
  );
  const hosted = yield* Layer.build(
    asThem.pipe(
      Layer.provideMerge(Gloups.layer(GloupsHandlers)),
      Layer.provide([Domain.InMemory, outside]),
    ),
  );
  const { journal, one } = yield* Effect.all({ journal: CutoverJournal.clientInProcess, one: bringer }, { concurrency: 1 }).pipe(
    Effect.provideContext(hosted),
  );
  return {
    journal,
    bring: ({ histories, write }) => Effect.forEach(histories, (history) => one({ history, write }), { concurrency: 1 }),
  };
});
