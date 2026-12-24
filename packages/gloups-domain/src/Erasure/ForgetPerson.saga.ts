import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import { Activity, DurableClock } from 'effect/workflow';

import { Account } from '../Account/Account.aggregate.ts';
import { AccountDirectory } from '../AccountDirectory.external.ts';
import { Body } from '../Body/Body.aggregate.ts';
import { CoachThread } from '../Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../Coach/CoachTurn.aggregate.ts';
import { DeleteTurn } from '../Coach/DeleteTurn.rewrite.ts';
import { TurnId } from '../Coach/Turn.id.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { DayId, dayOf } from '../Day/Day.id.ts';
import { monthIdOf } from '../Journal/Month.id.ts';
import { MonthBook } from '../Journal/MonthBook.view.ts';
import { Shelf } from '../Journal/Shelf.view.ts';
import { Cooking } from '../Kitchen/Cooking.aggregate.ts';
import { Favorites } from '../Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from '../Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../Kitchen/KitchenRun.id.ts';
import { ShoppingList } from '../Kitchen/ShoppingList.aggregate.ts';
import { PersonId } from '../Person.id.ts';
import { PhotoStore } from '../PhotoStore.external.ts';
import {
  DeleteAccount,
  DeleteBody,
  DeleteCooking,
  DeleteDay,
  DeleteFavorites,
  DeleteKitchenRun,
  DeleteShoppingList,
  DeleteThread,
} from './Forget.rewrite.ts';

/**
 * Removes everything a person left, one step at a time, and picks up where it
 * stopped. Then it looks again, until it finds nothing: what was on its way
 * when they asked may have been written after their days were gone.
 */
export class ForgetPerson extends Domain.Saga('ForgetPerson', { key: PersonId, input: {} }) {}

/** Longer than a model may take to answer, or a photo to arrive. */
const LOOK_AGAIN_AFTER = '10 minutes';
/** How many days, turns or runs one step removes. */
const AT_ONCE = 50;

type Failure = Domain.ConsistencyTimeout | InstanceType<typeof Domain.InvariantBroken>;

/** What an aggregate's client does to one of its instances. */
interface Erasable<Id> {
  readonly rewrite: (
    id: Id,
    rewrite: { readonly _tag: string },
    options: { readonly rewriteId: string },
  ) => Effect.Effect<Domain.Rewrite.Receipt, Failure>;
  readonly rewritten: (
    receipt: Domain.Rewrite.Receipt,
    options: { readonly timeout: '1 minute' },
  ) => Effect.Effect<void, Failure>;
}

/** A step that could not be done this time. */
class NotDone extends Schema.TaggedError<NotDone, { readonly brand: unique symbol }>()('NotDone', {}) {}

const patience = Schedule.min([Schedule.exponential('1 second'), Schedule.spaced('1 hour')]);

/** A step, tried until it is done: once their account is gone, nobody can ask again. */
const step = <A, E, R>(name: string, success: Schema.Codec<A, unknown>, execute: Effect.Effect<A, E, R>) =>
  Activity.make({
    name,
    success,
    error: NotDone,
    execute: Effect.catchCause(execute, (cause) =>
      Cause.hasInterrupts(cause)
        ? Effect.interrupt
        : Effect.andThen(Effect.logError('a step of an erasure failed, and will be tried again', cause), NotDone.make()),
    ),
  }).pipe(Activity.retry({ schedule: patience }), Effect.orDie);

export const ForgetPersonLive = ForgetPerson.toLayer(
  Effect.gen(function* () {
    const accounts = yield* Account;
    const bodies = yield* Body;
    const days = yield* Day;
    const lists = yield* ShoppingList;
    const favorites = yield* Favorites;
    const cookings = yield* Cooking;
    const runs = yield* KitchenRun;
    const threads = yield* CoachThread;
    const turns = yield* CoachTurn;
    const shelves = yield* Shelf;
    const books = yield* MonthBook;
    const directory = yield* AccountDirectory;
    const photos = yield* PhotoStore;

    const daysOf = Effect.fn('daysOf')(function* (person: PersonId) {
      const shelf = yield* shelves.get(person);
      const months = Option.match(shelf, { onNone: () => [], onSome: (one) => one.months });
      const read = yield* Effect.forEach(months, (month) => books.get(monthIdOf(person, month)), { concurrency: 5 });
      return Arr.flatMap(Arr.getSomes(read), (book) => Arr.map(book.days, ({ date }) => dayOf(person, date)));
    });

    /** One look: removes all it finds, and says how many events that was. */
    const look = Effect.fn('look')(function* (person: PersonId, turn: number) {
      const named = (name: string) => `${turn}:${name}`;
      const forget =
        <Id>(aggregate: Erasable<Id>, rewrite: { readonly _tag: string }) =>
        (id: Id) =>
          // Named after the look: a step tried again answers what it did the first time.
          aggregate.rewrite(id, rewrite, { rewriteId: `forget:${turn}` }).pipe(
            Effect.tap((receipt) => aggregate.rewritten(receipt, { timeout: '1 minute' })),
            Effect.map(({ changed }) => changed),
          );
      const each = Effect.fnUntraced(function* <Id>(
        name: string,
        ids: readonly Id[],
        remove: (id: Id) => Effect.Effect<number, Failure>,
      ) {
        const removed = yield* Effect.forEach(
          Arr.chunksOf(ids, AT_ONCE),
          (some, part) =>
            step(
              named(`${name}:${part}`),
              Schema.Int,
              Effect.map(Effect.forEach(some, remove, { concurrency: 5 }), Num.sumAll),
            ),
          { concurrency: 1 },
        );
        return Num.sumAll(removed);
      });

      // What still writes goes first, turns before days: a turn or a run that is gone writes on no day.
      const asked = yield* step(
        named('find what was asked'),
        Schema.Struct({ turns: Schema.Array(TurnId), runs: Schema.Array(KitchenRunId) }),
        Effect.gen(function* () {
          const thread = yield* threads.get(person);
          const cooking = yield* cookings.get(person);
          return { turns: thread.turns, runs: Arr.map(cooking.runs, (run) => KitchenRunId.make(run)) };
        }),
      );
      const turnsGone = yield* each('turns', asked.turns, forget(turns, DeleteTurn.make()));
      const runsGone = yield* each('runs', asked.runs, forget(runs, DeleteKitchenRun.make()));
      const found = yield* step(named('find days'), Schema.Array(DayId), daysOf(person));
      const daysGone = yield* each('days', found, forget(days, DeleteDay.make()));
      // Last: the thread and the kitchen are where the turns and the runs are found.
      const own = yield* step(
        named('person'),
        Schema.Int,
        Effect.map(
          Effect.all(
            [
              forget(threads, DeleteThread.make())(person),
              forget(cookings, DeleteCooking.make())(person),
              forget(lists, DeleteShoppingList.make())(person),
              forget(favorites, DeleteFavorites.make())(person),
              forget(bodies, DeleteBody.make())(person),
              forget(accounts, DeleteAccount.make())(person),
            ],
            { concurrency: 1 },
          ),
          Num.sumAll,
        ),
      );
      yield* step(named('photos'), Schema.Void, photos.removeAll({ person }));
      return Num.sumAll([turnsGone, runsGone, daysGone, own]);
    });

    return Effect.fn(function* ({ key: person }) {
      // First: their sessions end, so they write nothing more while the rest goes.
      yield* step('account', Schema.Void, directory.remove({ person }));
      let removed = yield* look(person, 0);
      for (let turn = 1; turn === 1 || removed > 0; turn += 1) {
        yield* DurableClock.sleep({ name: `before look ${turn}`, duration: LOOK_AGAIN_AFTER });
        removed = yield* look(person, turn);
      }
    });
  }),
);
