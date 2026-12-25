import type { Prediction } from '@alchemy.run/domain/Aggregate';
import type * as Decision from '@alchemy.run/domain/Decision';
import { type AccountState, newAccount } from '@gloups/domain/Account/Account.state';
import { Body } from '@gloups/domain/Body/Body.aggregate';
import { type BodyState, unknownBody } from '@gloups/domain/Body/Body.state';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import type { AddFoods } from '@gloups/domain/Day/AddFoods.command';
import { AskingEstimate } from '@gloups/domain/Day/AskingEstimate.decision';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import type { DayId } from '@gloups/domain/Day/Day.id';
import { type DayState, emptyDay, foldDay, holdsMeal } from '@gloups/domain/Day/Day.state';
import { EatingPlanned } from '@gloups/domain/Day/EatingPlanned.decision';
import { type DayMeal, lineId } from '@gloups/domain/Day/Meal';
import { MovingMeal } from '@gloups/domain/Day/MovingMeal.decision';
import { Favorites } from '@gloups/domain/Kitchen/Favorites.aggregate';
import { type FavoritesState, nothingPinned } from '@gloups/domain/Kitchen/Favorites.state';
import { nothingToBuy, type ShoppingState } from '@gloups/domain/Kitchen/Shopping.state';
import { ShoppingList } from '@gloups/domain/Kitchen/ShoppingList.aggregate';
import { personOf } from '@gloups/domain/owned';
import type { PersonId } from '@gloups/domain/Person.id';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';
import * as Rec from 'effect/Record';

import type { Entry } from './Outbox.ts';
import {
  bodyStream,
  dayStream,
  type Draft,
  favoritesStream,
  isOnBody,
  isOnFavorites,
  isOnShopping,
  shoppingStream,
  streamsOf,
} from './Write.ts';

/** What a sheet last said, as its query answers it. */
interface Sheet<State> {
  readonly state: Option.Option<State>;
  readonly cursor: number;
}

interface Asked<State> {
  /** None before the server ever answered. */
  readonly sheet: Option.Option<Sheet<State>>;
  readonly entries: readonly Entry[];
}

/** What a write is decided with, as the server will. */
const contextOf = ({ at, commandId }: Entry, person: PersonId) => ({
  now: DateTime.makeUnsafe(at),
  commandId,
  context: Context.make(CurrentPerson, { personId: person }),
});

/** The writes a sheet does not show yet: those still waiting, and those it has not caught up with. */
function unseen<State>({ entries, sheet }: Asked<State>, stream: string): Entry[] {
  const cursor = Option.match(sheet, { onNone: () => 0, onSome: (one) => one.cursor });
  return Arr.filter(entries, ({ committed, draft }) =>
    committed === null
      ? Arr.contains(streamsOf(draft.write), stream)
      : Arr.some(committed, (one) => one.stream === stream && one.version > cursor),
  );
}

/** What the server last said, then each write its sheet does not show yet, as `after` tells it. */
function shown<State>(
  asked: Asked<State>,
  { after, initial, stream }: {
    readonly stream: string;
    readonly initial: State;
    readonly after: (state: State, entry: Entry) => State;
  },
): State {
  const said = asked.sheet.pipe(
    Option.flatMap(({ state }) => state),
    Option.getOrElse(() => initial),
  );
  return Arr.reduce(unseen(asked, stream), said, after);
}

/** What the rules of an aggregate make of a write. One they refuse shows nothing: the server will say why. */
function predicted<State>(state: State, outcome: Prediction<State, unknown, unknown>): State {
  return outcome._tag === 'Accepted' ? outcome.state : state;
}

/** An event a decision records, on what it read under this name. */
interface Recorded {
  readonly name: string;
  readonly event: { readonly _tag: string };
}

interface Refusal {
  readonly _tag: string;
}

/**
 * What a decision would record, by its own rules. Domain predicts aggregates
 * only: this hands a decision the states it reads, and keeps what it records.
 */
function decided(
  { definition }: Decision.Any,
  entry: Entry,
  person: PersonId,
  states: Readonly<Record<string, unknown>>,
): readonly Recorded[] {
  const { commandId, context, now } = contextOf(entry, person);
  const reads = Rec.map(states, (state, name) => ({
    state,
    record: (event: Recorded['event']): Recorded => ({ name, event }),
  }));
  const outcome = definition.decide(reads, entry.draft.write, { commandId, now }) as Effect.Effect<
    readonly Recorded[],
    Refusal,
    CurrentPerson
  >;
  // Refused here, it shows nothing: the server will say why.
  return outcome.pipe(Effect.runSyncExitWith(context), Exit.getSuccess, Option.getOrElse(() => []));
}

const folds = foldDay as Readonly<Record<string, ((day: DayState, event: unknown) => DayState) | undefined>>;

function folded(day: DayState, events: readonly Recorded[]): DayState {
  return Arr.reduce(events, day, (state, { event }) => folds[event._tag]?.(state, event) ?? state);
}

/** Someone who pays: what is left is the server's to say, and it shows on the account. */
const unlimited: AccountState = { ...newAccount, plan: { ...newAccount.plan, paid: true } };

/** A decision over the day a thing leaves and the day it reaches, as one of them shows it. */
function acrossDays(
  decision: Decision.Any,
  entry: Entry,
  day: DayId,
  states: { readonly here: DayState; readonly there: DayState },
  { from, to }: { readonly from: DayId; readonly to: DayId },
): DayState {
  const events = decided(decision, entry, personOf(day), {
    from: from === day ? states.here : states.there,
    to: to === day ? states.here : states.there,
  });
  return folded(
    states.here,
    Arr.filter(events, ({ name }) => (name === 'from' ? from : to) === day),
  );
}

/** Whether the foods are there already: the server took them, and its answer was lost. */
function isAdded(day: DayState, { items, mealId }: AddFoods, { nextLine }: DayMeal): boolean {
  return Arr.some(
    day.meals,
    (meal) =>
      meal.id === mealId &&
      Arr.some(meal.items, ({ id, name }) => id === lineId(mealId, nextLine) && name === items[0]?.name),
  );
}

function dayAfter(day: DayId, here: DayState, entry: Entry): DayState {
  const { draft } = entry;
  if ('plan' in draft) {
    const there = { ...emptyDay, plans: [draft.plan] };
    return acrossDays(EatingPlanned, entry, day, { here, there }, draft.write);
  }
  if ('meal' in draft) {
    const { meal, write } = draft;
    if (write._tag === 'MoveMeal') {
      // It arrived, and the answer was lost: what was done to it there since then stands.
      const arrived = write.from !== day && holdsMeal({ day: here, mealId: write.mealId });
      return arrived ? here : acrossDays(MovingMeal, entry, day, { here, there: { ...emptyDay, meals: [meal] } }, write);
    }
    if (isAdded(here, write, meal)) return here;
  }
  if (draft.write._tag === 'AskEstimate') {
    return folded(here, decided(AskingEstimate, entry, personOf(day), { day: here, account: unlimited }));
  }
  // A write on the body names no day.
  if (!('day' in draft.write)) return here;
  return predicted(here, Day.predict(here, draft.write, contextOf(entry, personOf(day))));
}

/**
 * A day as the person left it: what the server last said, then every write it
 * does not show yet, run through the day's own rules. One the server already
 * took changes nothing, so nothing counts twice.
 */
export function shownDay({ day, ...asked }: Asked<DayState> & { readonly day: DayId }): DayState {
  return shown(asked, {
    stream: dayStream(day),
    initial: emptyDay,
    after: (state, entry) => dayAfter(day, state, entry),
  });
}

/** Whether the list counts this use already. */
function isCounted({ favorites }: FavoritesState, { uses, write }: Extract<Draft, { readonly uses: number }>): boolean {
  return Arr.some(favorites, (one) => one.id === write.favoriteId && one.uses > uses);
}

type Personal<State> = Asked<State> & { readonly person: PersonId };

/** The body as the person left it: a weight typed offline moves the budget at once. */
export function shownBody({ person, ...asked }: Personal<BodyState>): BodyState {
  return shown(asked, {
    stream: bodyStream(person),
    initial: unknownBody,
    after: (state, entry) => {
      const { write } = entry.draft;
      return isOnBody(write) ? predicted(state, Body.predict(state, write, contextOf(entry, person))) : state;
    },
  });
}

/** The shopping list as the person left it, and what is always at home. */
export function shownShopping({ person, ...asked }: Personal<ShoppingState>): ShoppingState {
  return shown(asked, {
    stream: shoppingStream(person),
    initial: nothingToBuy,
    after: (state, entry) => {
      const { write } = entry.draft;
      return isOnShopping(write) ? predicted(state, ShoppingList.predict(state, write, contextOf(entry, person))) : state;
    },
  });
}

/** What the person pinned, as they left it. A screen lists it with `byUse`. */
export function shownFavorites({ person, ...asked }: Personal<FavoritesState>): FavoritesState {
  return shown(asked, {
    stream: favoritesStream(person),
    initial: nothingPinned,
    after: (state, entry) => {
      const { draft } = entry;
      if (!isOnFavorites(draft.write)) return state;
      // A use adds one each time it is told: taken by the server, its answer lost, it would count twice.
      if ('uses' in draft && isCounted(state, draft)) return state;
      return predicted(state, Favorites.predict(state, draft.write, contextOf(entry, person)));
    },
  });
}
