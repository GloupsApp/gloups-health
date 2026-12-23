import * as Domain from '@alchemy.run/domain';
import { Account } from '@gloups/domain/Account/Account.aggregate';
import { RecordStoreEvent } from '@gloups/domain/Account/RecordStoreEvent.command';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { AskEstimate } from '@gloups/domain/Day/AskEstimate.command';
import { LogMeal } from '@gloups/domain/Day/LogMeal.command';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { PersonId } from '@gloups/domain/Person.id';
import type { Food } from '@gloups/domain/rules/meal';
import { Session } from '@gloups/domain/Session.middleware';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import { dual } from 'effect/Function';
import * as Layer from 'effect/Layer';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as Predicate from 'effect/Predicate';
import * as Rec from 'effect/Record';
import * as RpcClientError from 'effect/rpc/RpcClientError';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { Outbox } from '../src/Outbox.ts';
import { PhotoFiles, PhotoServer, PhotoUnreadable } from '../src/photos.ts';
import { personStore } from '../src/storage.ts';

export const sam = PersonId.make('sam');
export const alex = PersonId.make('alex');
export const monday = dayOf(sam, '2026-12-21');
export const tuesday = dayOf(sam, '2026-12-22');
export const noon = Date.UTC(2026, 11, 21, 12);

export const food = ({ kcal, name }: { readonly name: string; readonly kcal: number }): Food => ({
  name,
  hidden: false,
  confidence: 0.8,
  alternatives: [{ name: `${name}, brown`, kcal: kcal + 10, proteinG: 3, carbG: 20, fatG: 1, fiberG: 3, alcoholG: 0 }],
  portion: { quantity: 100, unit: 'g', grams: 100, kcal, proteinG: 3, carbG: 28, fatG: 0, fiberG: 1, alcoholG: 0 },
});
export const rice = food({ name: 'Rice', kcal: 130 });
export const chicken = food({ name: 'Chicken', kcal: 200 });

export const logged = (said: Partial<LogMeal> & Pick<LogMeal, 'mealId'>) =>
  LogMeal.make({
    day: monday,
    eatenAt: noon,
    mealType: 'lunch',
    source: 'manual',
    title: 'Rice and chicken',
    spread: 0,
    photos: [],
    items: [rice, chicken],
    ...said,
  });

export const asked = (said: Partial<AskEstimate> & Pick<AskEstimate, 'mealId'>) =>
  AskEstimate.make({
    day: monday,
    readingId: `r-${said.mealId}`,
    aim: { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'a bowl of rice', spoken: false } },
    eatenAt: noon,
    language: 'en',
    ...said,
  });

export const photographed = (mealId: string) =>
  asked({
    mealId,
    aim: {
      _tag: 'NewMeal',
      evidence: { _tag: 'Photo', key: `sam/${mealId}/0.jpg`, note: null, depth: null },
    },
  });

const SignedIn = Layer.succeed(Session, (effect) =>
  Effect.provideService(effect, CurrentPerson, { personId: sam }),
);
const Unlimited = Layer.succeed(Throttle, (effect) => effect);

/** The whole server in this process, signed in as Sam, and its aggregates for a test to reach behind the Api. */
export const Server = GloupsApi.layerClientInProcess.pipe(
  Layer.provide([SignedIn, Unlimited]),
  Layer.provideMerge(Gloups.layer(GloupsHandlers)),
  Layer.provide(Domain.InMemory),
);

/** Sam pays, so that nothing runs out. */
export const subscribed = Effect.gen(function* () {
  const accounts = yield* Account;
  yield* accounts.send(
    RecordStoreEvent.make({ person: sam, type: 'INITIAL_PURCHASE', product: 'plus', paidUntil: null, saidAt: 1 }),
  );
});

export const away = RpcClientError.RpcClientError.make({
  reason: RpcClientError.RpcClientDefect.make({ message: 'away', cause: 'away' }),
});

/** What happens to a command on its way: nothing, or this. */
export type Trouble = 'away' | 'lost reply' | 'defect' | { readonly fails: Failure } | null;
interface Failure {
  readonly _tag: string;
}
type Call = (...args: readonly unknown[]) => Effect.Effect<unknown, Failure>;
interface View {
  readonly snapshot: Call;
  readonly watch: (...args: readonly unknown[]) => Stream.Stream<unknown, Failure>;
}

/** The network between the phone and the server, as a test bends it. */
export class Network {
  /** Every command that left the phone, by its id. */
  readonly sent: string[] = [];
  /** Asked before each command. A read, which has no name here, only goes when nothing is wrong. */
  trouble: (tag: string | null, commandId: string) => Trouble = () => null;

  /** The Api's client, over this network. */
  readonly layer = Layer.effect(
    GloupsApi.Client,
    GloupsApi.Client.pipe(
      Effect.map((client) => {
        const calls = client as unknown as Readonly<Record<string, Call | View>>;
        const isUp = () => this.trouble(null, '') === null;
        const command = (tag: string, call: Call) => (input: unknown, options: { readonly commandId: string }) =>
          Effect.suspend(() => {
            this.sent.push(options.commandId);
            const trouble = this.trouble(tag, options.commandId);
            if (trouble === null) return call(input, options);
            if (trouble === 'away') return away;
            if (trouble === 'lost reply') return Effect.andThen(call(input, options), away);
            return trouble === 'defect' ? Effect.die('Internal server error') : Effect.fail(trouble.fails);
          });
        return Rec.map(calls, (call, name) =>
          Predicate.isFunction(call)
            ? command(name, call)
            : {
                ...call,
                snapshot: (...args: readonly unknown[]) => Effect.suspend(() => (isUp() ? call.snapshot(...args) : away)),
                watch: (...args: readonly unknown[]) =>
                  Stream.suspend(() => (isUp() ? call.watch(...args) : Stream.fail(away))),
              },
        ) as unknown as typeof client;
      }),
    ),
  );
}

/** The files of the phone, and the photos the server has. */
export class Photos {
  readonly files = new Map<string, Uint8Array>();
  readonly kept = new Set<string>();
  /** What the next calls of the server fail with. */
  fails: Effect.Error<ReturnType<PhotoServer['Service']['save']>> | null = null;

  readonly layer = Layer.merge(
    Layer.succeed(
      PhotoFiles,
      PhotoFiles.of({
        read: (file) =>
          Effect.suspend(() => {
            const photo = this.files.get(file);
            return photo === undefined ? PhotoUnreadable.make() : Effect.succeed(photo);
          }),
        remove: (file) => Effect.sync(() => void this.files.delete(file)),
      }),
    ),
    Layer.succeed(
      PhotoServer,
      PhotoServer.of({
        save: (key) =>
          Effect.suspend(() => {
            if (this.fails !== null) return Effect.fail(this.fails);
            this.kept.add(key);
            return Effect.void;
          }),
        remove: (key) =>
          Effect.suspend(() => {
            if (this.fails !== null && this.fails._tag !== 'PhotoRefused') return Effect.fail(this.fails);
            this.kept.delete(key);
            return Effect.void;
          }),
      }),
    ),
  );
}

/** A phone: its storage, its files and its network, which outlive the app. */
export const makePhone = Effect.gen(function* () {
  const services = yield* Layer.build(KeyValueStore.layerMemory);
  const store = Context.get(services, KeyValueStore.KeyValueStore);
  const network = new Network();
  const photos = new Photos();
  /** The app over another storage, for a test that breaks it. */
  const over =
    (storage: KeyValueStore.KeyValueStore) =>
    <A, E, R>(use: (outbox: Outbox['Service']) => Effect.Effect<A, E, R>) =>
      Effect.flatMap(Outbox, use).pipe(
        Effect.provide(
          Outbox.layer.pipe(
            Layer.provideMerge(network.layer),
            Layer.provide(photos.layer),
            Layer.provide(personStore(sam)),
            Layer.provide(Layer.succeed(KeyValueStore.KeyValueStore, storage)),
          ),
        ),
      );
  /** `run` is one run of the app, from its start to its end. */
  return { store, network, photos, over, run: over(store) };
});

/** The ids of what still waits, and of what was dropped with the reason. */
export const summary = (outbox: Outbox['Service']) =>
  Effect.map(outbox.current, ({ dropped, entries }) => ({
    waiting: Arr.flatMap(entries, (one) => (one.committed === null ? [one.commandId] : [])),
    dropped: Arr.map(dropped, ({ entry, reason }) => [entry.commandId, reason]),
  }));

/** Runs this, and expects it to answer that. */
export const answers: {
  (expected: unknown): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<void, E, R>;
  <A, E, R>(effect: Effect.Effect<A, E, R>, expected: unknown): Effect.Effect<void, E, R>;
} = dual(2, <A, E, R>(effect: Effect.Effect<A, E, R>, expected: unknown) =>
  Effect.map(effect, (answer) => expect<unknown>(answer).toEqual(expected)),
);

/** The same, of the part of the answer that is told. */
export const resembles: {
  (expected: object): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<void, E, R>;
  <A, E, R>(effect: Effect.Effect<A, E, R>, expected: object): Effect.Effect<void, E, R>;
} = dual(2, <A, E, R>(effect: Effect.Effect<A, E, R>, expected: object) =>
  Effect.map(effect, (answer) => expect<unknown>(answer).toMatchObject(expected)),
);

/**
 * Waits for what the outbox does by itself. Its waits are on the test's clock,
 * but the server in this process answers when it can.
 */
export const eventually = Effect.fnUntraced(function* <A, E, R>(read: Effect.Effect<A, E, R>, expected: unknown) {
  for (let turn = 0; turn < 500; turn += 1) {
    const found = yield* read;
    if (Equal.equals(found, expected)) return;
    yield* TestClock.withLive(Effect.sleep('10 millis'));
  }
  yield* answers(read, expected);
});
