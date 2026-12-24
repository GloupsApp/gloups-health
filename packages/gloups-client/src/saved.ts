import { DayId } from '@gloups/domain/Day/Day.id';
import { MonthId } from '@gloups/domain/Journal/Month.id';
import { PersonId } from '@gloups/domain/Person.id';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Stream from 'effect/Stream';
import * as Query from 'effect/ui/Query';

import { GloupsUI } from './GloupsUI.ts';
import { Outbox } from './Outbox.ts';
import { SAVED_WITHIN } from './storage.ts';
import { bodyStream, dayStream, favoritesStream, shoppingStream } from './Write.ts';

/** What a sheet last said: none before the phone ever saw it, nor while nothing was said of it yet. */
export const stateOf = <State>(
  sheet: AsyncResult.AsyncResult<{ readonly state: Option.Option<State> }, unknown>,
): Option.Option<State> =>
  sheet.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state),
  );

/** The entry's values, ending as it fails. A failure still being looked into again is not one yet. */
const valuesOf = <A, E, R>(changes: Stream.Stream<AsyncResult.AsyncResult<A, E>, never, R>) =>
  changes.pipe(
    Stream.flatMap((result): Stream.Stream<A, E> => {
      if (result._tag === 'Success') return Stream.succeed(result.value);
      return result._tag === 'Failure' && !result.waiting && !Cause.hasInterruptsOnly(result.cause)
        ? Stream.failCause(result.cause)
        : Stream.empty;
    }),
  );

/**
 * Follows a sheet of the server for as long as someone looks at it. When the
 * network goes, what was last seen stays, marked as waiting, until the sheet is
 * back. A phone that has nothing to show fails instead, so the screen can say so.
 */
const followed = <A, E extends { readonly _tag: string }, R, R2>(
  sheet: Stream.Stream<AsyncResult.AsyncResult<A, E>, never, R>,
  saved: Effect.Effect<AsyncResult.AsyncResult<A, E>, never, R2>,
) => {
  const isPassing = ({ _tag }: E) => _tag === 'Unknown' || _tag === 'TimedOut';
  return valuesOf(sheet).pipe(
    Stream.tapError((error) => (isPassing(error) ? Query.reconnecting : Effect.void)),
    Stream.retry(
      Schedule.spaced('5 seconds').pipe(
        Schedule.setInputType<E>(),
        Schedule.while(({ input }) =>
          Effect.map(saved, (result) => isPassing(input) && result.pipe(AsyncResult.value, Option.isSome)),
        ),
      ),
    ),
  );
};

/**
 * Tells the outbox what a sheet shows, once it is stored too: said before, an
 * app killed in between would start again without the write. A later sheet
 * speaks for the one before.
 */
const tellingOutbox =
  (outbox: Outbox['Service'], stream: string) =>
  <A extends { readonly cursor: number }, E, R>(sheets: Stream.Stream<A, E, R>) =>
    Stream.switchMap(sheets, (sheet) =>
      outbox
        .seen(stream, sheet.cursor)
        .pipe(Effect.delay(SAVED_WITHIN), Stream.fromEffectDrain, (telling) => Stream.concat(Stream.succeed(sheet), telling)),
    );

/** One day. What was last seen of it shows at once, with no network too. */
export class SavedDay extends Query.StreamService<SavedDay>()('gloups/SavedDay', {
  args: { day: DayId },
  success: GloupsUI.DaySheet.SnapshotSchema,
  error: GloupsUI.DaySheet.error,
  persist: true,
}) {}

export const SavedDayLive = SavedDay.toLayer(
  Effect.map(Outbox, (outbox) => ({ day }: { readonly day: DayId }) =>
    followed(GloupsUI.DaySheet.changes({ key: day }), SavedDay.peek({ day })).pipe(
      tellingOutbox(outbox, dayStream(day)),
    ),
  ),
);

/** The body: weights, activity, the goal and the reviews of the budget. */
export class SavedBody extends Query.StreamService<SavedBody>()('gloups/SavedBody', {
  args: { person: PersonId },
  success: GloupsUI.BodySheet.SnapshotSchema,
  error: GloupsUI.BodySheet.error,
  persist: true,
}) {}

export const SavedBodyLive = SavedBody.toLayer(
  Effect.map(Outbox, (outbox) => ({ person }: { readonly person: PersonId }) =>
    followed(GloupsUI.BodySheet.changes({ key: person }), SavedBody.peek({ person })).pipe(
      tellingOutbox(outbox, bodyStream(person)),
    ),
  ),
);

/** The account: what was agreed to, the kitchen, the plan, and what the free plan has left. */
export class SavedMe extends Query.StreamService<SavedMe>()('gloups/SavedMe', {
  args: { person: PersonId },
  success: GloupsUI.Me.SnapshotSchema,
  error: GloupsUI.Me.error,
  persist: true,
}) {}

export const SavedMeLive = SavedMe.toLayer(({ person }) =>
  followed(GloupsUI.Me.changes({ key: person }), SavedMe.peek({ person })),
);

/** The shopping list, and what is always at home. */
export class SavedShopping extends Query.StreamService<SavedShopping>()('gloups/SavedShopping', {
  args: { person: PersonId },
  success: GloupsUI.ShoppingSheet.SnapshotSchema,
  error: GloupsUI.ShoppingSheet.error,
  persist: true,
}) {}

export const SavedShoppingLive = SavedShopping.toLayer(
  Effect.map(Outbox, (outbox) => ({ person }: { readonly person: PersonId }) =>
    followed(GloupsUI.ShoppingSheet.changes({ key: person }), SavedShopping.peek({ person })).pipe(
      tellingOutbox(outbox, shoppingStream(person)),
    ),
  ),
);

/** What the person pinned. */
export class SavedFavorites extends Query.StreamService<SavedFavorites>()('gloups/SavedFavorites', {
  args: { person: PersonId },
  success: GloupsUI.FavoriteList.SnapshotSchema,
  error: GloupsUI.FavoriteList.error,
  persist: true,
}) {}

export const SavedFavoritesLive = SavedFavorites.toLayer(
  Effect.map(Outbox, (outbox) => ({ person }: { readonly person: PersonId }) =>
    followed(GloupsUI.FavoriteList.changes({ key: person }), SavedFavorites.peek({ person })).pipe(
      tellingOutbox(outbox, favoritesStream(person)),
    ),
  ),
);

/** The cooking sessions, for whoever cooks with no network. `draftAt` and `currentAt` say what still counts. */
export class SavedCooking extends Query.StreamService<SavedCooking>()('gloups/SavedCooking', {
  args: { person: PersonId },
  success: GloupsUI.CookingSheet.SnapshotSchema,
  error: GloupsUI.CookingSheet.error,
  persist: true,
}) {}

export const SavedCookingLive = SavedCooking.toLayer(({ person }) =>
  followed(GloupsUI.CookingSheet.changes({ key: person }), SavedCooking.peek({ person })),
);

/**
 * What the person eats again and again, with all that a repeat needs. It says
 * nothing of what waits: the outbox cannot know when it has caught up.
 */
export class SavedHabits extends Query.StreamService<SavedHabits>()('gloups/SavedHabits', {
  args: { person: PersonId },
  success: GloupsUI.Habits.SnapshotSchema,
  error: GloupsUI.Habits.error,
  persist: true,
}) {}

export const SavedHabitsLive = SavedHabits.toLayer(({ person }) =>
  followed(GloupsUI.Habits.changes({ key: person }), SavedHabits.peek({ person })),
);

/**
 * A month of the journal. Unlike the others it ends with its failure, what was
 * last seen still there: the progress page, which alone reads it, asks for it
 * again by itself, and says whether the network or the server is late.
 */
export class SavedMonth extends Query.StreamService<SavedMonth>()('gloups/SavedMonth', {
  args: { month: MonthId },
  success: GloupsUI.MonthBook.SnapshotSchema,
  error: GloupsUI.MonthBook.error,
  persist: true,
}) {}

export const SavedMonthLive = SavedMonth.toLayer(({ month }) =>
  valuesOf(GloupsUI.MonthBook.changes({ key: month })),
);
