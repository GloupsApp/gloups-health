import type { DayId } from '@gloups/domain/Day/Day.id';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import { uuidV4Unsafe } from 'effect/crypto/SecureRandom';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as Ref from 'effect/Ref';
import type * as RpcClientError from 'effect/rpc/RpcClientError';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';

import { PhotoFiles, PhotoServer } from './photos.ts';
import { type Verdict, verdictOf } from './verdict.ts';
import { Draft, eatenAnyway, madeBy, namesOf, photosIn, plansOn, streamsOf } from './Write.ts';

/** One stream a write committed to, and its version from then on. */
const Commit = Schema.Struct({ stream: Schema.String, version: Schema.Int });

/** One write, under the id it keeps for as long as it is here. */
export const Entry = Schema.Struct({
  commandId: Schema.String,
  /** The id it goes under, once the server has refused its own and it became another write. */
  sentAs: Schema.optionalKey(Schema.String),
  /** When the person made it. */
  at: Schema.Int,
  draft: Draft,
  /** Whether its photo has arrived. */
  uploaded: Schema.Boolean,
  /** Whether the server may hold it without having said so: a reply can be lost. */
  sent: Schema.Boolean,
  /** How often the server broke on it. A network that is away is not the entry's fault. */
  tries: Schema.Int,
  /** It is not sent before then. */
  waitsUntil: Schema.NullOr(Schema.Int),
  /**
   * Null until it landed, then where: it shows until the sheet of each of these
   * has it, so that no figure steps back.
   */
  committed: Commit.pipe(Schema.Array, Schema.NullOr),
});
export type Entry = typeof Entry.Type;

/** A write the server will not take, for the person to hear of. */
const Dropped = Schema.Struct({
  entry: Entry,
  /**
   * The name of the refusal, `Expired` after a week, or `Broken` when the server
   * kept failing on it. What a plan takes with it has the reason of the plan.
   */
  reason: Schema.String,
});

const Row = Schema.Union([Entry, Dropped]);

export const OutboxState = Schema.Struct({
  /** Oldest first. */
  entries: Schema.Array(Entry),
  dropped: Schema.Array(Dropped),
  /** The keys of photos that arrived for a meal that never will. */
  unwanted: Schema.Array(Schema.String),
  /**
   * What this version of the app cannot read, as it was stored. It is tried
   * again at each start, for a version that can, until the person was told.
   */
  unread: Schema.Array(Schema.Unknown),
});
export type OutboxState = typeof OutboxState.Type;

const empty: OutboxState = { entries: [], dropped: [], unwanted: [], unread: [] };

/** A server that keeps breaking on one entry: how long it waits each time, before it is given up. */
const PATIENCE = [
  Duration.minutes(1),
  Duration.minutes(10),
  Duration.hours(1),
  Duration.hours(12),
];
/** A meal a week old is no longer worth landing in a day long closed. */
const EXPIRY_MS = Duration.toMillis('7 days');
/** How long everything waits when nobody answers, or when the server asks for calm. */
const PAUSE_MS = Duration.toMillis('1 minute');
/** A command is small. A reply that takes longer is lost, and asking again is safe. */
const COMMAND_TIMEOUT = Duration.seconds(30);
const PHOTO_TIMEOUT = Duration.minutes(2);

const KEY = 'outbox';
/** Rows are read one by one: one that this app cannot read must not take the others with it. */
const Saved = Schema.fromJsonString(
  Schema.Struct({
    entries: Schema.Array(Schema.Unknown),
    dropped: Schema.Array(Schema.Unknown),
    unwanted: Schema.Array(Schema.String),
    unread: Schema.Array(Schema.Unknown),
  }),
);
/** All that is asked of a row this app cannot read: the file it keeps. */
const Photographed = Schema.Struct({ draft: Schema.Struct({ photo: Schema.String }) });

const encode = Schema.encodeEffect(Schema.fromJsonString(OutboxState));

function readable<S extends Schema.Constraint & { readonly DecodingServices: never }>(
  schema: S,
  rows: readonly unknown[],
): S['Type'][] {
  return Arr.getSomes(Arr.map(rows, (row) => Schema.decodeUnknownOption(schema)(row)));
}

/** What was stored, each row where this app can read it. */
function restored(saved: typeof Saved.Type): OutboxState {
  // What an earlier version could not read is older than all it wrote since.
  const rows = [...saved.unread, ...saved.entries, ...saved.dropped];
  return {
    entries: readable(Entry, rows),
    dropped: readable(Dropped, rows),
    unwanted: saved.unwanted,
    unread: Arr.filter(rows, (row) => !Option.isSome(Schema.decodeUnknownOption(Row)(row))),
  };
}

const waiting = (entry: Entry) => entry.committed === null;

/** The files something still waits for. */
function filesOf({ entries, unread }: OutboxState): string[] {
  return [
    ...Arr.flatMap(entries, ({ committed, draft }) =>
      committed === null && 'photo' in draft && draft.photo !== undefined ? [draft.photo] : [],
    ),
    ...Arr.map(readable(Photographed, unread), ({ draft }) => draft.photo),
  ];
}

/** The key of the photo an entry brings. */
function photoOf({ draft }: Entry): string | null {
  return 'photo' in draft && draft.photo !== undefined ? (photosIn(draft.write)[0] ?? null) : null;
}

/** The photo that must arrive before the command of an entry goes. */
function unsentPhoto(entry: Entry): { readonly key: string; readonly file: string } | null {
  const { draft, uploaded } = entry;
  const key = photoOf(entry);
  return key !== null && !uploaded && 'photo' in draft && draft.photo !== undefined ? { key, file: draft.photo } : null;
}

/**
 * Without these entries. Their photos go too, unless another entry names them,
 * or the server may hold the meal: losing the photo of a meal that landed is
 * worse than keeping one for nothing.
 */
function without(state: OutboxState, gone: readonly Entry[]): OutboxState {
  const left = Arr.filter(state.entries, (one) => !Arr.some(gone, ({ commandId }) => commandId === one.commandId));
  const named = Arr.flatMap(left, ({ draft }) => photosIn(draft.write));
  const orphans = Arr.flatMap(gone, (entry) => {
    const key = entry.sent ? null : photoOf(entry);
    return key === null || Arr.contains(named, key) ? [] : [key];
  });
  return { ...state, entries: left, unwanted: Arr.dedupe([...state.unwanted, ...orphans]) };
}

function updated(state: OutboxState, commandId: string, change: Partial<Entry>): OutboxState {
  return {
    ...state,
    entries: Arr.map(state.entries, (one) => (one.commandId === commandId ? { ...one, ...change } : one)),
  };
}

/** The oldest entry that may go now: neither held, nor behind one that is held and about the same thing. */
function nextOf({ entries }: OutboxState, now: number): Entry | null {
  const held = new Set<string>();
  for (const entry of entries) {
    if (!waiting(entry)) continue;
    const names = namesOf(entry.draft.write);
    const isHeld = (entry.waitsUntil ?? 0) > now || Arr.some(names, (name) => held.has(name));
    if (!isHeld) return entry;
    for (const name of names) held.add(name);
  }
  return null;
}

/**
 * What must reach the server before the plans of these days are changed, by id
 * and in order: what waits on them or on the list, and what each has to wait
 * behind. A meal taken off counts too, since the plan it came from is to be
 * eaten again. But not one brought by another write that waits: no plan made it.
 */
function toSendBefore({ entries }: OutboxState, days: readonly DayId[]): string[] {
  const wanted = new Set(plansOn(days));
  const unplanned = Arr.flatMap(entries, (entry) =>
    waiting(entry) && entry.draft.write._tag !== 'EatPlanned' ? madeBy(entry) : [],
  );
  return Arr.reduceRight(entries, [] as string[], (ids, entry) => {
    const { write } = entry.draft;
    const names = namesOf(write);
    const freesPlan =
      write._tag === 'RemoveMeal' && Arr.contains(days, write.day) && !Arr.some(names, (name) => unplanned.includes(name));
    if (!waiting(entry) || !(freesPlan || Arr.some(names, (name) => wanted.has(name)))) return ids;
    for (const name of names) wanted.add(name);
    return [entry.commandId, ...ids];
  });
}

/** An entry with the later ones that make no sense without the meal, the plan, the line or the favourite it was to bring. */
function withFollowers({ entries }: OutboxState, commandId: string): Entry[] {
  const gone: Entry[] = [];
  const missing = new Set<string>();
  for (const entry of entries) {
    if (!waiting(entry)) continue;
    const made = madeBy(entry);
    const needed = Arr.difference(namesOf(entry.draft.write), made);
    if (entry.commandId === commandId || Arr.some(needed, (name) => missing.has(name))) {
      gone.push(entry);
      for (const name of made) missing.add(name);
    } else {
      // Brought by another write after all, as when a photo gives way to a meal typed in.
      for (const name of made) missing.delete(name);
    }
  }
  return gone;
}

/**
 * What goes with an entry the server will not take. What was done to a meal it
 * never had, the server refuses by itself. But the moment of a plan is there
 * without it, and may hold another: the server would eat that one, and buy for
 * a dish nobody planned.
 */
function refusedWith(state: OutboxState, { commandId, draft }: Entry): Entry[] {
  return draft.write._tag === 'PlanMeal'
    ? Arr.filter(withFollowers(state, commandId), (one) => one.commandId !== commandId)
    : [];
}

/** It landed: it stays only for the sheets that have still to show it. */
function landed(
  state: OutboxState,
  { commandId, draft }: Entry,
  commits: readonly (typeof Commit.Type)[] | null,
): OutboxState {
  const streams = streamsOf(draft.write);
  const awaited = Arr.filter(commits ?? [], ({ stream }) => Arr.contains(streams, stream));
  return updated(state, commandId, { committed: Arr.map(awaited, ({ stream, version }) => ({ stream, version })) });
}

function isAwaited({ entries }: OutboxState, stream: string): boolean {
  return Arr.some(entries, ({ committed }) => Arr.some(committed ?? [], (one) => one.stream === stream));
}

/** Without what the sheet of this stream shows from now on. */
function shownUpTo(state: OutboxState, stream: string, cursor: number): OutboxState {
  const entries = Arr.flatMap(state.entries, (entry) => {
    if (entry.committed === null) return [entry];
    const committed = Arr.filter(entry.committed, (one) => one.stream !== stream || one.version > cursor);
    return Arr.isReadonlyArrayNonEmpty(committed) ? [{ ...entry, committed }] : [];
  });
  return { ...state, entries };
}

/** The phone could not store what someone did, or no command holds it: nothing was kept. */
export const NotKept = Schema.TaggedStruct('NotKept', {});
export const notKept = NotKept.make({});

/** Something the person did before could not be sent, so what must come after it was not either. */
const StillWaiting = Schema.TaggedStruct('StillWaiting', {});

/** A name nothing else has, for a write, a meal, or a line. */
export const newId = Effect.sync(() => uuidV4Unsafe());

/** Any command of the Api, sent by its name. */
type Send = (
  input: object,
  options: { readonly commandId: string },
) => Effect.Effect<
  { readonly commits: readonly { readonly stream: string; readonly version: number }[] },
  RpcClientError.RpcClientError | { readonly _tag: string }
>;

/** What the person did that the server has not taken yet, in order, kept across restarts. */
export class Outbox extends Context.Service<
  Outbox,
  {
    /** What it holds now, then after each change. */
    readonly changes: Stream.Stream<OutboxState>;
    readonly current: Effect.Effect<OutboxState>;
    /**
     * Keeps a write, which is sent as soon as it can be, under this id or one of
     * its own. The same id is kept once. It ends even if whoever asked is gone.
     */
    readonly add: (draft: Draft, commandId?: string) => Effect.Effect<void, typeof NotKept.Type>;
    /**
     * Sends what may go now, in order, and ends when all of it was tried. The
     * outbox does it by itself after each write and when a wait is over; the app
     * asks for it when it comes to the front, or when the network is back.
     */
    readonly flush: Effect.Effect<void>;
    /** The same, without waiting for what was held: the person asks, or has just subscribed. */
    readonly retry: Effect.Effect<void>;
    /**
     * Tells the server what does not wait here, after what waits on the plans of
     * these days, and on the list, when it is asked. Nothing else is waited for,
     * and no other write goes until it is over. It ends even if whoever asked is gone.
     */
    readonly inTurn: <A, E, R>(
      days: readonly DayId[],
      tell: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, E | typeof StillWaiting.Type, R>;
    /** Gives up a write that waits, and those that make no sense without it. */
    readonly forget: (commandId: string) => Effect.Effect<void>;
    /** The person has read what was dropped, and what this app could not read. */
    readonly acknowledge: Effect.Effect<void>;
    /** The sheet of this stream shows everything up to `cursor`. */
    readonly seen: (stream: string, cursor: number) => Effect.Effect<void>;
    /** Forgets everything: nothing of a signed-out account is sent. */
    readonly clear: Effect.Effect<void>;
  }
>()('@gloups/client/Outbox') {}

/**
 * Whether what the person writes may leave the phone, which only whoever knows
 * what they agreed to can say. While it is false, the outbox keeps what it is
 * given. It does not look by itself: flush it once this turns true.
 */
export const MaySend = Context.Reference<Ref.Ref<boolean>>('@gloups/client/MaySend', {
  defaultValue: () => Ref.makeUnsafe(true),
});

export const OutboxLive = Layer.effect(
  Outbox,
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    const files = yield* PhotoFiles;
    const photos = yield* PhotoServer;
    const api = yield* GloupsApi.Client;
    const scope = yield* Effect.scope;
    const maySend = yield* MaySend;

    // A phone that cannot read must not go on: the next write would replace what waits.
    const text = yield* Effect.orDie(store.get(KEY));
    const state = yield* SubscriptionRef.make(
      Schema.decodeUnknownOption(Saved)(text).pipe(Option.match({ onNone: () => empty, onSome: restored })),
    );
    const current = SubscriptionRef.get(state);

    const save = (next: OutboxState) =>
      Arr.every([next.entries, next.dropped, next.unwanted, next.unread], Arr.isReadonlyArrayEmpty)
        ? store.remove(KEY)
        : encode(next).pipe(
            Effect.orDie,
            Effect.flatMap((json) => store.set(KEY, json)),
          );

    /** Stores a change before anyone sees it, then frees the files nothing waits for any more. */
    const keep = <E>(
      change: (state: OutboxState) => OutboxState,
      whenStorageFails: (error: KeyValueStore.KeyValueStoreError) => Effect.Effect<void, E>,
    ) =>
      SubscriptionRef.modifyEffect(state, (before) => {
        const next = change(before);
        const freed = Arr.difference(filesOf(before), filesOf(next));
        const stored = next === before ? Effect.void : save(next).pipe(Effect.catch(whenStorageFails));
        return Effect.as(stored, [freed, next] as const);
      }).pipe(Effect.flatMap(Effect.forEach((file) => files.remove(file), { concurrency: 1, discard: true })));

    /**
     * A change that is true whether or not the phone could store it. At worst
     * the next launch sends a write again, under the id the server knows.
     */
    const update = (change: (state: OutboxState) => OutboxState) =>
      keep(change, () => Effect.logWarning('The outbox could not be stored'));

    const drop = (commandId: string, reason: string, change: Partial<Entry> = {}) =>
      update((before) =>
        Option.match(
          Arr.findFirst(before.entries, (one) => one.commandId === commandId && waiting(one)),
          {
            // Forgotten meanwhile.
            onNone: () => before,
            onSome: (one) => {
              const entry = { ...one, ...change };
              const gone = [entry, ...refusedWith(before, one)];
              return {
                ...without(before, gone),
                dropped: [...before.dropped, ...Arr.map(gone, (each) => ({ entry: each, reason }))],
              };
            },
          },
        ),
      );

    /** Ends once nobody wants the entry any more: it was given up, or its person signed out. */
    const isForgotten = (commandId: string) =>
      SubscriptionRef.changes(state).pipe(
        Stream.filter(({ entries }) => !Arr.some(entries, (one) => one.commandId === commandId)),
        Stream.runHead,
        Effect.as(null),
      );

    /** Does this for an entry, for as long as it is wanted. Answers null once it is done, or why it was not. */
    const attempt = <A, E>(
      { commandId }: Entry,
      work: Effect.Effect<A, E>,
      done: (state: OutboxState, answer: A | null) => OutboxState,
    ): Effect.Effect<Verdict | null> =>
      work.pipe(
        Effect.raceFirst(isForgotten(commandId)),
        Effect.matchCauseEffect({
          onFailure: (cause) => cause.pipe(verdictOf, Effect.succeed),
          onSuccess: (answer) => Effect.as(update((before) => done(before, answer)), null),
        }),
      );

    const upload = (entry: Entry, { file, key }: { readonly key: string; readonly file: string }) =>
      attempt(
        entry,
        files.read(file).pipe(
          Effect.flatMap((photo) => photos.save(key, photo)),
          Effect.timeout(PHOTO_TIMEOUT),
        ),
        (before) => updated(before, entry.commandId, { uploaded: true }),
      ).pipe(Effect.withSpan('Outbox.upload'));

    const deliver = (entry: Entry) => {
      const { commandId, draft, sentAs = commandId } = entry;
      const { _tag, ...input } = draft.write;
      const send = api[_tag] as Send;
      return attempt(
        entry,
        update((before) => updated(before, commandId, { sent: true })).pipe(
          Effect.andThen(send(input, { commandId: sentAs })),
          Effect.timeout(COMMAND_TIMEOUT),
          Effect.map(({ commits }) => commits),
        ),
        (before, commits) => landed(before, entry, commits),
      ).pipe(Effect.withSpan('Outbox.deliver'));
    };

    /** A plan that is gone was eaten all the same: its meal goes in its place, and the server hears of it under another id. */
    const refused = Effect.fnUntraced(function* (entry: Entry, reason: string) {
      const meal = reason === 'PlanNotFound' ? eatenAnyway(entry.draft) : null;
      if (meal === null) return yield* drop(entry.commandId, reason, { sent: false });
      const sentAs = yield* newId;
      yield* update((before) => updated(before, entry.commandId, { sentAs, draft: meal, sent: false }));
    });

    const settle = Effect.fnUntraced(function* (entry: Entry, verdict: Exclude<Verdict, { _tag: 'Away' }>) {
      const { commandId, sent, tries } = entry;
      const now = yield* Clock.currentTimeMillis;
      const change = (to: Partial<Entry>) => update((before) => updated(before, commandId, to));
      switch (verdict._tag) {
        case 'Busy':
          return yield* change({ sent });
        case 'Later':
          // The phone's clock may be ahead of the server's.
          return yield* change({ sent: false, waitsUntil: Math.max(verdict.until, now + PAUSE_MS) });
        case 'Refused':
          return yield* refused(entry, verdict.reason);
        case 'Broken': {
          const patience = PATIENCE[tries];
          if (patience === undefined) return yield* drop(commandId, 'Broken');
          return yield* change({ tries: tries + 1, waitsUntil: now + Duration.toMillis(patience) });
        }
      }
    });

    /** An attempt, and what its answer makes of the entry. */
    const told = (entry: Entry, trying: Effect.Effect<Verdict | null>) =>
      Effect.tap(trying, (verdict) =>
        verdict === null || verdict._tag === 'Away' ? Effect.void : settle(entry, verdict),
      );

    /** Before then the server asked for calm. */
    const calmUntil = yield* Ref.make(0);
    /** When the outbox wakes by itself, null when nothing waits for a time. */
    const alarm = yield* SubscriptionRef.make<number | null>(null);

    const pause = Effect.fnUntraced(function* (verdict: Verdict) {
      const until = (yield* Clock.currentTimeMillis) + PAUSE_MS;
      if (verdict._tag === 'Busy') yield* Ref.set(calmUntil, until);
      return until;
    });

    /** One command at a time leaves the phone. A photo, which can take minutes, holds none back. */
    const speaking = yield* Semaphore.make(1);

    /** An entry as it is now, unless it went or was given up meanwhile. */
    const stillThere = (commandId: string) =>
      Effect.map(current, ({ entries }) =>
        Arr.findFirst(entries, (one) => one.commandId === commandId && waiting(one)),
      );

    /** Sends an entry once nothing else is on its way. */
    const sendNext = ({ commandId }: Entry) =>
      Effect.gen(function* () {
        const entry = yield* stillThere(commandId);
        return Option.isNone(entry) ? null : yield* told(entry.value, deliver(entry.value));
      }).pipe(
        (one) => speaking.withPermit(one),
        // Whoever waits to speak goes next, or a long outbox would keep them waiting to its end.
        Effect.tap((verdict) => (verdict === null ? Effect.yieldNow : Effect.void)),
      );

    /** Sends an entry to its end, whether or not it was held. */
    const sendNow = Effect.fnUntraced(function* (commandId: string) {
      for (;;) {
        const entry = yield* stillThere(commandId);
        if (Option.isNone(entry)) return;
        const verdict = yield* deliver(entry.value);
        if (verdict === null) continue;
        // The person asked for this try: it is none of those the entry has before it is given up.
        if (verdict._tag !== 'Refused') return yield* Effect.fail(StillWaiting.make({}));
        yield* settle(entry.value, verdict);
      }
    });

    /** Everything that may go, in order. Answers until when all of it must wait, if it must. */
    const sendAll = Effect.fnUntraced(function* () {
      for (;;) {
        const now = yield* Clock.currentTimeMillis;
        const { entries } = yield* current;
        const expired = Arr.filter(entries, (one) => now - one.at > EXPIRY_MS);
        yield* Effect.forEach(
          expired,
          (one) => (waiting(one) ? drop(one.commandId, 'Expired') : update((before) => without(before, [one]))),
          { concurrency: 1, discard: true },
        );
        const left = yield* current;
        const next = nextOf(left, now);
        if (next === null) return null;
        const photo = unsentPhoto(next);
        const verdict = yield* photo === null ? sendNext(next) : told(next, upload(next, photo));
        if (verdict?._tag === 'Away' || verdict?._tag === 'Busy') return yield* pause(verdict);
      }
    });

    const removeUnwanted = Effect.fnUntraced(function* () {
      const { unwanted } = yield* current;
      for (const key of unwanted) {
        const outcome = yield* photos.remove(key).pipe(Effect.timeout(COMMAND_TIMEOUT), Effect.exit);
        const verdict = Exit.isSuccess(outcome) ? null : verdictOf(outcome.cause);
        if (verdict?._tag === 'Away' || verdict?._tag === 'Busy') return yield* pause(verdict);
        // One the server will not remove is left to its own clean-up.
        yield* update((before) => ({ ...before, unwanted: Arr.filter(before.unwanted, (one) => one !== key) }));
      }
      return null;
    });

    const sending = yield* Semaphore.make(1);
    const flush = Effect.gen(function* () {
      if (!(yield* Ref.get(maySend))) return;
      const calm = yield* Ref.get(calmUntil);
      if (calm > (yield* Clock.currentTimeMillis)) return;
      const paused = (yield* sendAll()) ?? (yield* removeUnwanted());
      const { entries } = yield* current;
      const waits = Arr.flatMap(entries, (one) =>
        waiting(one) && one.waitsUntil !== null ? [one.waitsUntil] : [],
      );
      yield* SubscriptionRef.set(
        alarm,
        paused ?? (Arr.isArrayNonEmpty(waits) ? Arr.min(waits, Order.Number) : null),
      );
    }).pipe((all) => sending.withPermit(all), Effect.withSpan('Outbox.flush'));
    // It takes its turn at once, so whoever asks next waits behind it.
    const flushSoon = flush.pipe(Effect.forkIn(scope, { startImmediately: true }), Effect.asVoid);
    /** Ends what it began, whatever becomes of the screen that asked for it. */
    const toTheEnd = <A, E, R>(work: Effect.Effect<A, E, R>) =>
      work.pipe(Effect.forkIn(scope), Effect.flatMap(Fiber.join));

    yield* SubscriptionRef.changes(alarm).pipe(
      Stream.switchMap((at) =>
        at === null
          ? Stream.empty
          : Stream.fromEffect(
              Clock.currentTimeMillis.pipe(Effect.flatMap((now) => Effect.sleep(Math.max(0, at - now)))),
            ),
      ),
      // In a fiber of its own: a flush sets the alarm, which ends the wait that began it.
      Stream.runForEach(() => flushSoon),
      Effect.forkScoped,
    );
    yield* flushSoon;

    return Outbox.of({
      changes: SubscriptionRef.changes(state),
      current,
      add: Effect.fn('Outbox.add')(function* (draft: Draft, given?: string) {
        const commandId = given ?? (yield* newId);
        const at = yield* Clock.currentTimeMillis;
        const entry: Entry = {
          commandId,
          at,
          draft,
          uploaded: false,
          sent: false,
          tries: 0,
          waitsUntil: null,
          committed: null,
        };
        yield* keep(
          (before) =>
            Arr.some(before.entries, (one) => one.commandId === commandId)
              ? before
              : {
                  ...before,
                  entries: [...before.entries, entry],
                  unwanted: Arr.difference(before.unwanted, photosIn(draft.write)),
                },
          () => Effect.fail(notKept),
        );
        yield* flushSoon;
      }, toTheEnd),
      flush,
      retry: Ref.set(calmUntil, 0).pipe(
        Effect.andThen(
          update((before) => ({
            ...before,
            entries: Arr.map(before.entries, (one) => ({ ...one, waitsUntil: null })),
          })),
        ),
        Effect.andThen(flush),
      ),
      inTurn: (days, tell) =>
        current.pipe(
          // Chosen now, and not when its turn comes: what is written meanwhile goes after it.
          Effect.map((asked) => toSendBefore(asked, days)),
          Effect.flatMap((ids) =>
            Effect.forEach(ids, sendNow, { concurrency: 1, discard: true }).pipe(
              Effect.andThen(tell),
              (all) => speaking.withPermit(all),
              Effect.ensuring(flushSoon),
              toTheEnd,
            ),
          ),
          Effect.withSpan('Outbox.inTurn'),
        ),
      forget: (commandId) =>
        update((before) => without(before, withFollowers(before, commandId))).pipe(Effect.andThen(flushSoon), toTheEnd),
      acknowledge: update((before) => ({ ...before, dropped: [], unread: [] })).pipe(toTheEnd),
      seen: (stream, cursor) =>
        Effect.flatMap(current, (before) =>
          isAwaited(before, stream) ? update((now) => shownUpTo(now, stream, cursor)) : Effect.void,
        ),
      clear: Effect.gen(function* () {
        const { unwanted } = yield* Effect.map(current, (before) =>
          without(before, Arr.filter(before.entries, waiting)),
        );
        yield* update(() => empty);
        yield* files.removeAll;
        // Once nothing is on its way any more: a photo that arrives later would stay for ever.
        yield* Effect.forEach(unwanted, (key) => Effect.ignore(photos.remove(key)), {
          concurrency: 4,
          discard: true,
        }).pipe((all) => sending.withPermit(all), Effect.timeout('5 seconds'), Effect.ignore);
      }).pipe(Effect.withSpan('Outbox.clear')),
    });
  }),
);
