import * as Domain from '@alchemy.run/domain';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as SchemaAST from 'effect/SchemaAST';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { PersonId } from '../src/Person.id.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle, Throttled } from '../src/Throttle.middleware.ts';

class Asked extends Domain.Event('Asked', {}) {}

class Ask extends Domain.Command('Ask', {
  middleware: [Session, Throttle],
  input: { person: PersonId },
  events: [Asked],
}) {}

class Desk extends Domain.Aggregate('Desk', {
  id: PersonId,
  state: Schema.Struct({ asked: Schema.Int }),
  initial: { asked: 0 },
  commands: [Ask],
  keyOf: (command) => command.person,
  decide: { Ask: () => [Asked.make()] },
  evolve: { Asked: (state) => ({ asked: state.asked + 1 }) },
}) {}

class Desks extends Domain.Model('Desks', { aggregates: [Desk] }) {}
class DesksApi extends Domain.Api('DesksApi', { model: Desks, commands: ['Ask'] }) {}

const sam = PersonId.make('sam');
const signedIn = Layer.succeed(Session, Effect.provideService(CurrentPerson, { personId: sam }));

it.live('a limit knows who asks and for what, and its refusal reaches the caller typed', () =>
  Effect.gen(function* () {
    const calls: string[] = [];
    const once = Layer.succeed(Throttle, (effect, { rpc }) =>
      Effect.gen(function* () {
        const { personId } = yield* CurrentPerson;
        calls.push(`${personId} ${rpc._tag}`);
        return yield* calls.length > 1 ? Throttled.make() : effect;
      }),
    );
    const client = yield* DesksApi.clientInProcess.pipe(Effect.provide(Layer.merge(signedIn, once)));

    yield* client.Ask({ person: sam });
    const refused = yield* client.Ask({ person: sam }).pipe(Effect.flip);

    expect(refused).toEqual(Throttled.make());
    expect(calls).toEqual(['sam Ask', 'sam Ask']);
  }).pipe(Effect.scoped, Effect.provide(Desks.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory)))),
);

it('a refusal over HTTP says there were too many requests', () => {
  expect(SchemaAST.resolveAt<number>('httpApiStatus')(Throttled.ast)).toBe(429);
});
