import * as Domain from '@alchemy.run/domain';
import { Account } from '@gloups/domain/Account/Account.aggregate';
import { RecordStoreEvent } from '@gloups/domain/Account/RecordStoreEvent.command';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { SignedOut } from '@gloups/contracts';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { ReviewingBudget } from '@gloups/domain/Journal/ReviewingBudget.policy';
import { DroppingLines } from '@gloups/domain/Kitchen/DroppingLines.policy';
import type { PersonId } from '@gloups/domain/Person.id';
import { ReadingPlate } from '@gloups/domain/Reading/ReadingPlate.policy';
import { Session } from '@gloups/domain/Session.middleware';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import { Silence } from '@gloups/domain/testing/silence';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import { dual } from 'effect/Function';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as Predicate from 'effect/Predicate';
import * as Rec from 'effect/Record';
import * as RpcClientError from 'effect/rpc/RpcClientError';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { Outbox, OutboxLive } from '../src/Outbox.ts';
import { PhotoFiles, PhotoServer, PhotoUnreadable } from '../src/photos.ts';
import { keptFor } from '../src/phone.ts';
import { personStore } from '../src/storage.ts';
import { sam } from './fixtures.ts';

const SignedIn = Layer.succeed(Session, (effect) =>
  Effect.provideService(effect, CurrentPerson, { personId: sam }),
);
const Unlimited = Layer.succeed(Throttle, (effect) => effect);

/**
 * The server writes by itself too, when it reads a plate, reviews a budget or
 * takes the lines of a dish off the list. Not here: a test tells what the
 * phone's own writes did.
 */
const ByHandAlone = Layer.mergeAll(
  Layer.succeed(ReadingPlate, () => Effect.void),
  Layer.succeed(ReviewingBudget, () => Effect.void),
  Layer.succeed(DroppingLines, () => Effect.void),
);

/** The whole server in this process, signed in as Sam, and its aggregates for a test to reach behind the Api. */
export const Server = GloupsApi.layerClientInProcess.pipe(
  Layer.provide([SignedIn, Unlimited]),
  Layer.provideMerge(Gloups.layer(Layer.merge(GloupsHandlers, ByHandAlone))),
  Layer.provide([Domain.InMemory, Silence]),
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

  private readonly down = Latch.makeUnsafe();
  /** Fails what is followed once the network goes. */
  private readonly cutOff = this.down.await.pipe(Effect.andThen(away), Stream.fromEffectDrain);
  /** The network goes, under whatever is being followed too. */
  readonly goAway = Effect.sync(() => {
    this.trouble = () => 'away';
    this.down.openUnsafe();
  });
  readonly comeBack = Effect.sync(() => {
    this.trouble = () => null;
    this.down.closeUnsafe();
  });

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
                  Stream.suspend(() =>
                    isUp() ? Stream.merge(call.watch(...args), this.cutOff) : Stream.fail(away),
                  ),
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
  /** How long an upload is on its way, before the server has the photo. */
  uploading: Effect.Effect<void> = Effect.void;
  /** The photos the server fails to remove. */
  readonly stuck = new Set<string>();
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
        removeAll: Effect.sync(() => this.files.clear()),
      }),
    ),
    Layer.succeed(
      PhotoServer,
      PhotoServer.of({
        save: (key) =>
          Effect.suspend(() => {
            if (this.fails !== null) return Effect.fail(this.fails);
            return Effect.andThen(
              this.uploading,
              Effect.sync(() => void this.kept.add(key)),
            );
          }),
        remove: (key) =>
          Effect.suspend(() => {
            if (this.fails !== null && this.fails._tag !== 'PhotoRefused') return Effect.fail(this.fails);
            if (this.stuck.has(key)) return SignedOut.make();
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
  const memory = Context.get(services, KeyValueStore.KeyValueStore);
  /** What a write to the storage waits for: a test makes the phone slow with it. */
  const disk: { writing: Effect.Effect<void> } = { writing: Effect.void };
  const store = {
    ...memory,
    set: (key: string, value: string | Uint8Array) =>
      Effect.andThen(
        Effect.suspend(() => disk.writing),
        memory.set(key, value),
      ),
  };
  const network = new Network();
  const photos = new Photos();
  /** All the app keeps for someone, over this phone. Each one built is a launch of the app. */
  const app = (person: PersonId) =>
    keptFor(person).pipe(
      Layer.provideMerge(network.layer),
      Layer.provide([photos.layer, Layer.succeed(KeyValueStore.KeyValueStore, store)]),
    );
  /** The outbox alone, over another storage for a test that breaks it. */
  const over =
    (storage: KeyValueStore.KeyValueStore) =>
    <A, E, R>(use: (outbox: Outbox['Service']) => Effect.Effect<A, E, R>) =>
      Effect.flatMap(Outbox, use).pipe(
        Effect.provide(
          OutboxLive.pipe(
            Layer.provideMerge(network.layer),
            Layer.provide(photos.layer),
            Layer.provide(personStore(sam)),
            Layer.provide(Layer.succeed(KeyValueStore.KeyValueStore, storage)),
          ),
        ),
      );
  /** `run` is one run of the app, from its start to its end. */
  return { store, disk, network, photos, app, over, run: over(store) };
});

/** The ids of what still waits, and of what was dropped with the reason. */
export const summary = (outbox: Outbox['Service']) =>
  Effect.map(outbox.current, ({ dropped, entries }) => ({
    waiting: Arr.flatMap(entries, (one) => (one.committed === null ? [one.commandId] : [])),
    dropped: Arr.map(dropped, ({ entry, reason }) => [entry.commandId, reason]),
  }));

/** What the phone stored of the outbox, and the same with this done to it. */
const Rows = Schema.fromJsonString(
  Schema.Struct({
    entries: Schema.Array(Schema.Unknown),
    dropped: Schema.Array(Schema.Unknown),
    unread: Schema.Array(Schema.Unknown),
    unwanted: Schema.Array(Schema.String),
  }),
);
const STORED = 'gloups.p.sam.outbox';
export const stored = (store: KeyValueStore.KeyValueStore) =>
  store.get(STORED).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Rows)));
export const restore = Effect.fnUntraced(function* (
  store: KeyValueStore.KeyValueStore,
  change: (rows: typeof Rows.Type) => Partial<typeof Rows.Type>,
) {
  const rows = yield* stored(store);
  const text = yield* Schema.encodeEffect(Rows)({ ...rows, ...change(rows) });
  yield* store.set(STORED, text);
});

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
