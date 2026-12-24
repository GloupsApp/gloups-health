import type * as Domain from '@alchemy.run/domain';
import { Account } from '@gloups/domain/Account/Account.aggregate';
import { Body } from '@gloups/domain/Body/Body.aggregate';
import { CoachThread } from '@gloups/domain/Coach/CoachThread.aggregate';
import { CoachTurn } from '@gloups/domain/Coach/CoachTurn.aggregate';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { Cooking } from '@gloups/domain/Kitchen/Cooking.aggregate';
import { Favorites } from '@gloups/domain/Kitchen/Favorites.aggregate';
import { ShoppingList } from '@gloups/domain/Kitchen/ShoppingList.aggregate';
import { type DateTime, Effect, Schema } from 'effect';
import { Digest } from 'effect/crypto';
import { digestOf } from './digest.ts';

/** One history as it travels: the events are written as the journal itself keeps them. */
const historyOf = <
  const Name extends string,
  Id extends Schema.Top,
  const Events extends ReadonlyArray<Schema.Top>,
>(aggregate: {
  readonly aggregateName: Name;
  readonly definition: { readonly id: Id; readonly events: Events };
}) =>
  Schema.Struct({
    aggregate: Schema.Literal(aggregate.aggregateName),
    id: aggregate.definition.id,
    events: Schema.Array(
      Schema.Struct({ event: Schema.Union(aggregate.definition.events), at: Schema.DateTimeUtcFromMillis }),
    ),
  });

/** What becomes of one instance: exactly what `importEvents` answers. */
export const History = Schema.Union([
  historyOf(Account),
  historyOf(Body),
  historyOf(ShoppingList),
  historyOf(Favorites),
  historyOf(Cooking),
  historyOf(CoachThread),
  historyOf(CoachTurn),
  historyOf(Day),
]);
export type History = typeof History.Type;

/** No instance is ever at this version, so an import that expects it writes nothing. */
const NEVER = -1;

/** What became of one history. */
export const Outcome = Schema.Union([
  Schema.TaggedStruct('Kept', {
    stream: Schema.String,
    /** Where the import left the instance. */
    version: Schema.Int,
    /** Where it is now: further, when something was written since. */
    now: Schema.Int,
    /** False when an earlier run had brought it in. */
    written: Schema.Boolean,
  }),
  /** The instance never got this history: it is empty at 0, and otherwise holds something else. */
  Schema.TaggedStruct('Absent', { now: Schema.Int }),
  /** One of its events is dated in the future. */
  Schema.TaggedStruct('Future', {}),
]);
export type Outcome = typeof Outcome.Type;

interface Told<Id, Event> {
  readonly id: Id;
  readonly events: ReadonlyArray<{ readonly event: Event; readonly at: DateTime.Utc }>;
}

interface Importing<Id, Event> {
  readonly import: (
    id: Id,
    events: Told<Id, Event>['events'],
    options: { readonly commandId: string; readonly expectedVersion: number },
  ) => Effect.Effect<
    { readonly stream: string; readonly version: number },
    Domain.UnexpectedVersion | Domain.ImportOutOfOrder
  >;
}

const written = Schema.encodeEffect(Schema.fromJsonString(History));

/** Names what a history holds: one thing changed in it gives another. */
const historyDigest = (history: History) => written(history).pipe(Effect.orDie, Effect.flatMap(digestOf));

/** Brings histories in, through the journal hosted here. Nothing wakes for them: no policy, no saga. */
export const bringer = Effect.gen(function* () {
  const accounts = yield* Account;
  const bodies = yield* Body;
  const lists = yield* ShoppingList;
  const favorites = yield* Favorites;
  const cooking = yield* Cooking;
  const threads = yield* CoachThread;
  const turns = yield* CoachTurn;
  const days = yield* Day;
  const crypto = yield* Digest.Digest;

  return Effect.fnUntraced(function* (input: {
    readonly history: History;
    /** False only asks what became of it. */
    readonly write: boolean;
  }): Effect.fn.Return<Outcome> {
    const { history, write } = input;
    const digest = yield* historyDigest(history).pipe(Effect.provideService(Digest.Digest, crypto));
    // Sent again under it, a history answers the same receipt. Another history is refused.
    const name = `import:${history.aggregate}:${history.id}:${digest}`;

    const send =
      <Id, Event>(aggregate: Importing<Id, Event>, { events, id }: Told<Id, Event>) =>
      (commandId: string, expectedVersion: number) =>
        aggregate.import(id, events, { commandId, expectedVersion }).pipe(
          Effect.map(({ stream, version }) => ({ _tag: 'Kept' as const, stream, version })),
          Effect.catchTags({
            UnexpectedVersion: ({ version }) => Effect.succeed({ _tag: 'Absent' as const, now: version }),
            ImportOutOfOrder: () => Effect.succeed({ _tag: 'Future' as const }),
          }),
        );
    const sending = (() => {
      switch (history.aggregate) {
        case 'Account':
          return send(accounts, history);
        case 'Body':
          return send(bodies, history);
        case 'ShoppingList':
          return send(lists, history);
        case 'Favorites':
          return send(favorites, history);
        case 'Cooking':
          return send(cooking, history);
        case 'CoachThread':
          return send(threads, history);
        case 'CoachTurn':
          return send(turns, history);
        case 'Day':
          return send(days, history);
      }
    })();

    const before = yield* sending(name, NEVER);
    if (before._tag === 'Kept') {
      // Under a name nothing was sent with, the refusal says where the instance is.
      const here = yield* sending(`${name}:now`, NEVER);
      return { ...before, now: here._tag === 'Absent' ? here.now : before.version, written: false };
    }
    if (before._tag === 'Future' || !write || before.now > 0) return before;
    const after = yield* sending(name, 0);
    return after._tag === 'Kept' ? { ...after, now: after.version, written: true } : after;
  });
});
