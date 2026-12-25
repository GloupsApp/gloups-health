import * as Domain from '@alchemy.run/domain';
import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import type * as Effect from 'effect/Effect';
import { constVoid } from 'effect/Function';
import * as Rec from 'effect/Record';

import { Account } from '../src/Account/Account.aggregate.ts';
import { HealthConsentGiven } from '../src/Account/GiveHealthConsent.command.ts';
import { Me } from '../src/Account/Me.view.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { AccountDirectory } from '../src/AccountDirectory.external.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { BodySheet } from '../src/Body/BodySheet.view.ts';
import { WeighedIn } from '../src/Body/WeighIn.command.ts';
import { ThreadCleared } from '../src/Coach/ClearThread.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet } from '../src/Coach/CoachTurnSheet.view.ts';
import { Conversation } from '../src/Coach/Conversation.view.ts';
import { AskEstimate, EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { LogMeal, MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { HungerNoted } from '../src/Day/NoteHunger.command.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { EraseAccount, ErasureAsked } from '../src/Erasure/EraseAccount.command.ts';
import { Erasure } from '../src/Erasure/Erasure.aggregate.ts';
import { ForgetPerson } from '../src/Erasure/ForgetPerson.saga.ts';
import { RemovingPhotos, RemovingPhotosLive } from '../src/Erasure/RemovingPhotos.policy.ts';
import { CoachExchange } from '../src/Export/CoachExchange.view.ts';
import { Gloups } from '../src/Gloups.model.ts';
import { Habits } from '../src/Journal/Habits.view.ts';
import { MealHistory } from '../src/Journal/MealHistory.query.ts';
import { monthIdOf } from '../src/Journal/Month.id.ts';
import { MonthBook } from '../src/Journal/MonthBook.view.ts';
import { Shelf } from '../src/Journal/Shelf.view.ts';
import { weekIdOf } from '../src/Journal/Week.id.ts';
import { WeekPlan } from '../src/Journal/WeekPlan.view.ts';
import { KitchenAsked, KitchenRunStarted } from '../src/Kitchen/AskKitchen.command.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { CookingSheet } from '../src/Kitchen/CookingSheet.view.ts';
import { FavoriteList } from '../src/Kitchen/FavoriteList.view.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { KitchenRunSheet } from '../src/Kitchen/KitchenRunSheet.view.ts';
import { FavoritePinned } from '../src/Kitchen/PinFavorite.command.ts';
import { PantrySet } from '../src/Kitchen/ChangePantry.command.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { ShoppingSheet } from '../src/Kitchen/ShoppingSheet.view.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { planOf } from '../src/rules/planned.ts';
import { asked, one, said, wentBy } from './Coach.fixtures.ts';
import {
  asAlex,
  asSam,
  day,
  lunch,
  lunchLogged,
  monday,
  noon,
  onStoryTime,
  rice,
  sam,
  tuesday,
} from './Day.fixtures.ts';
import { gloups } from './Gloups.fixtures.ts';
import { eaten } from './Journal.fixtures.ts';
import { toldLate } from './told-late.ts';

/** The days and their photos, with nobody to read them. */
class Photographed extends Domain.Model('Photographed', {
  aggregates: [Day, Account],
  decisions: [AskingEstimate],
  policies: [RemovingPhotos],
}) {}

const erase = EraseAccount.make({ person: sam });
const run = KitchenRunId.make('sam.run-1');
const start = [Story.clock(noon), asSam] as const;

const plate = EstimateAsked.make({
  readingId: 'r-1',
  mealId: 'm-2',
  aim: { _tag: 'NewMeal', evidence: { _tag: 'Photo', key: 'sam/m-2/0.jpg', note: null, depth: null } },
  eatenAt: noon,
  language: 'en',
});

/** Something in everything a person can have, by the name of what holds it: what an erasure must empty. */
const filled = {
  Account: Story.given(Account.ref(sam), HealthConsentGiven.make({ version: 1, givenAt: noon })),
  Body: Story.given(Body.ref(sam), WeighedIn.make({ at: noon, kg: 72 })),
  Day: Story.given(day, lunchLogged, plate),
  ShoppingList: Story.given(ShoppingList.ref(sam), PantrySet.make({ pantry: ['rice'] })),
  Favorites: Story.given(
    Favorites.ref(sam),
    FavoritePinned.make({
      favorite: { id: 'f-1', kind: 'food', title: 'Rice', items: [rice], sourceMealId: null, sourceItemId: null },
    }),
  ),
  Cooking: Story.given(Cooking.ref(sam), KitchenRunStarted.make({ run })),
  KitchenRun: Story.given(
    KitchenRun.ref(run),
    KitchenAsked.make({ language: 'en', wish: { _tag: 'Ideas', date: '2026-12-21', mealType: 'dinner' } }),
  ),
  CoachTurn: Story.given(CoachTurn.ref(one), asked(), said({ text: 'Du riz.' })),
  CoachThread: Story.given(CoachThread.ref(sam), ...wentBy(one)),
};

/** Two more days: one with only a plan, and one of the month before with only a word on hunger. */
const otherDays = [
  Story.given(
    Day.ref(tuesday),
    MealPlanned.make({ plan: { mealType: 'lunch', ...planOf({ title: 'Soup', totalKcal: 300 }) } }),
  ),
  Story.given(Day.ref(dayOf(sam, '2026-11-30')), HungerNoted.make({ level: 'hungry' })),
];

/** Each view of all that, once it is gone. */
const unseen = [
  Story.view(Me, Account.ref(sam), Story.none),
  Story.view(BodySheet, Body.ref(sam), Story.none),
  Story.view(DaySheet, day, Story.none),
  Story.view(MonthBook, monthIdOf(sam, '2026-12'), Story.none),
  Story.view(WeekPlan, weekIdOf(sam, '2026-12-21'), Story.none),
  Story.view(Shelf, sam, Story.none),
  Story.view(Habits, sam, Story.none),
  Story.view(ShoppingSheet, ShoppingList.ref(sam), Story.none),
  Story.view(FavoriteList, Favorites.ref(sam), Story.none),
  Story.view(CookingSheet, Cooking.ref(sam), Story.none),
  Story.view(KitchenRunSheet, KitchenRun.ref(run), Story.none),
  Story.view(CoachTurnSheet, CoachTurn.ref(one), Story.none),
  Story.view(Conversation, sam, Story.none),
  Story.view(CoachExchange, CoachTurn.ref(one), Story.none),
];

const aggregates = Arr.map(Gloups.aggregates, (aggregate): Aggregate.Any => aggregate);
/** The state of what these steps filled, before any event. */
const emptied = (steps: readonly { readonly ref: Aggregate.Ref }[]) =>
  Arr.flatMap(steps, ({ ref }) =>
    Arr.flatMap(aggregates, ({ aggregateName, definition }) =>
      aggregateName === ref.aggregate ? [Story.state(ref, definition.initial as object)] : [],
    ),
  );

/** The account goes first, then all the rest, photos last. */
const forgets = [
  Story.call(AccountDirectory.remove, { person: sam }),
  Story.succeed(AccountDirectory.remove, undefined),
  Story.call(PhotoStore.removeAll, { person: sam }),
  Story.succeed(PhotoStore.removeAll, undefined),
] as const;
/** Then it looks again. */
const looksAgain = [
  Story.saga(ForgetPerson, sam, { _tag: 'Running' }),
  Story.advance('10 minutes'),
  Story.call(PhotoStore.removeAll, { person: sam }),
  Story.succeed(PhotoStore.removeAll, undefined),
] as const;

describe('EraseAccount', () => {
  it('is told of everything a person can have, and of every view of it', () => {
    const names = Arr.map(aggregates, ({ aggregateName }) => aggregateName);
    expect(Arr.difference(names, Arr.map(Rec.values(filled), ({ ref }) => ref.aggregate))).toEqual(['Erasure']);
    expect(Arr.map(unseen, ({ view }) => view.viewName)).toEqual(Arr.map(Gloups.views, ({ viewName }) => viewName));
  });

  it('can delete everything a person can have', () => {
    const deleted = Arr.flatMap(Gloups.definitions.rewrites ?? [], ({ definition }) =>
      definition.delete === true ? [definition.of.aggregateName] : [],
    );
    const names = Arr.map(aggregates, ({ aggregateName }) => aggregateName);
    expect(Arr.difference(names, deleted)).toEqual(['Erasure']);
  });

  it.effect('leaves nothing of a person, in any state or any view', () =>
    gloups()(
      ...start,
      ...Rec.values(filled),
      ...otherDays,
      // All of it is there first, or finding none of it after would say nothing.
      ...Arr.map(unseen, ({ key, view }) => Story.view(view, key, constVoid)),
      Story.when(erase),
      Story.then(Erasure.ref(sam), ErasureAsked.make({})),
      ...forgets,
      ...looksAgain,
      Story.saga(ForgetPerson, sam, { _tag: 'Completed', result: undefined }),
      ...emptied([...Rec.values(filled), ...otherDays]),
      ...unseen,
      Story.query(MealHistory, { words: null }, []),
    ),
  );

  it.effect('finds the turns of a conversation cleared before, when they are not deleted yet', () =>
    gloups()(
      ...start,
      filled.CoachTurn,
      filled.CoachThread,
      Story.given(CoachThread.ref(sam), ThreadCleared.make({ turns: [one] })),
      Story.when(erase),
      Story.then(Erasure.ref(sam), ErasureAsked.make({})),
      ...forgets,
      ...looksAgain,
      Story.saga(ForgetPerson, sam, { _tag: 'Completed', result: undefined }),
      ...emptied([filled.CoachTurn, filled.CoachThread]),
      Story.view(CoachExchange, CoachTurn.ref(one), Story.none),
    ),
  );

  it.effect('asked twice, is done once', () =>
    gloups()(
      ...start,
      Story.when(erase),
      Story.then(Erasure.ref(sam), ErasureAsked.make({})),
      ...forgets,
      Story.when(erase),
      ...looksAgain,
      Story.saga(ForgetPerson, sam, { _tag: 'Completed', result: undefined }),
      Story.when(erase),
    ),
  );

  it.effect('goes on looking while something is found', () =>
    gloups()(
      ...start,
      Story.when(erase),
      Story.then(Erasure.ref(sam), ErasureAsked.make({})),
      ...forgets,
      // Sent before the account went, and written after everything had.
      Story.given(day, lunchLogged),
      ...looksAgain,
      Story.state(day, Day.definition.initial),
      ...looksAgain,
      Story.saga(ForgetPerson, sam, { _tag: 'Completed', result: undefined }),
    ),
  );

  it.effect('is tried again until it is done', () =>
    gloups()(
      ...start,
      filled.Account,
      Story.when(erase),
      Story.then(Erasure.ref(sam), ErasureAsked.make({})),
      Story.call(AccountDirectory.remove, { person: sam }),
      Story.die(AccountDirectory.remove, new Error('the database is away')),
      Story.saga(ForgetPerson, sam, { _tag: 'Running' }),
      Story.advance('1 second'),
      ...forgets,
      ...looksAgain,
      Story.saga(ForgetPerson, sam, { _tag: 'Completed', result: undefined }),
    ).pipe(onStoryTime),
  );

  it.effect("is nobody else's to ask", () =>
    gloups()(...start, asAlex, Story.when(erase), Story.rejected(NotYours.make())),
  );
});

const photographed = <E, R>(meanwhile: Effect.Effect<unknown, E, R>) =>
  Story.make(Photographed, {
    layer: toldLate({ policy: RemovingPhotos, live: RemovingPhotosLive, meanwhile }),
    stub: [PhotoStore],
  });

describe('RemovingPhotos', () => {
  const remove = Story.when(RemoveMeal.make({ day: monday, mealId: 'm-1' }));
  const removed = MealRemoved.make({ mealId: 'm-1', photos: ['sam/m-1/0.jpg'], unread: [] });

  it.effect('has the photos of a meal go with it', () =>
    gloups()(
      ...start,
      Story.given(day, lunchLogged),
      remove,
      Story.then(day, removed),
      Story.call(PhotoStore.remove, { keys: ['sam/m-1/0.jpg'] }),
      Story.succeed(PhotoStore.remove, undefined),
    ),
  );

  const mealId = 'm-1';
  const again = { day: monday, mealId, eatenAt: noon } as const;
  const [key] = lunch.photos;

  it.effect('keeps those of a meal that was logged again by the time it is told', () => {
    const { mealType, source, title } = lunch;
    const log = LogMeal.make({ ...again, mealType, source, title, spread: 0, photos: [key], items: [rice] });
    const back = newMeal({ ...lunch, model: null, scale: null, spread: 0, foods: [rice] });
    return photographed(Day.use((days) => days.send(log)))(
      ...start,
      Story.given(day, lunchLogged),
      remove,
      Story.then(day, removed, MealLogged.make({ meal: back })),
    );
  });

  it.effect('keeps those of a meal that is being read again by the time it is told', () => {
    const { day: on, ...reading } = {
      ...again,
      readingId: 'r-1',
      aim: { _tag: 'NewMeal', evidence: { _tag: 'Photo', key, note: null, depth: null } },
      language: 'en',
    } as const;
    const askAgain = AskEstimate.make({ day: on, ...reading });
    return photographed(AskingEstimate.use((asking) => asking.send(askAgain)))(
      ...start,
      Story.given(day, lunchLogged),
      remove,
      Story.then(day, removed, EstimateAsked.make(reading)),
      Story.then(Account.ref(sam), AnalysisReserved.make({ runId: `${monday}/r-1`, on: '2026-12-21' })),
    );
  });

  it.effect('asks for nothing when there were none', () =>
    gloups()(
      ...start,
      Story.given(day, ...eaten({ id: 'm-3', eatenAt: noon })),
      Story.when(RemoveMeal.make({ day: monday, mealId: 'm-3' })),
      Story.then(day, MealRemoved.make({ mealId: 'm-3', photos: [], unread: [] })),
    ),
  );
});
