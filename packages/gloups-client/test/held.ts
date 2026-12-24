import { Body } from '@gloups/domain/Body/Body.aggregate';
import { WeighedIn } from '@gloups/domain/Body/WeighIn.command';
import { EstimateAsked } from '@gloups/domain/Day/AskEstimate.command';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { EstimateFailed } from '@gloups/domain/Day/FailEstimate.command';
import { MealLogged } from '@gloups/domain/Day/LogMeal.command';
import { newMeal } from '@gloups/domain/Day/Meal';
import { MealPlanned } from '@gloups/domain/Day/PlanMeal.command';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { ShoppingItemChecked } from '@gloups/domain/Kitchen/CheckShoppingItem.command';
import { Favorites } from '@gloups/domain/Kitchen/Favorites.aggregate';
import { FavoritePinned } from '@gloups/domain/Kitchen/PinFavorite.command';
import type { ShoppingItem } from '@gloups/domain/Kitchen/ShoppingItem';
import { ShoppingList } from '@gloups/domain/Kitchen/ShoppingList.aggregate';
import { ShoppingItemsAdded } from '@gloups/domain/Kitchen/StockUp.command';
import { FavoriteUsed } from '@gloups/domain/Kitchen/UseFavorite.command';
import { planOf } from '@gloups/domain/rules/planned';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Struct from 'effect/Struct';

import type { Entry } from '../src/Outbox.ts';
import { shownBody, shownDay, shownFavorites, shownShopping } from '../src/overlay.ts';
import { chicken, copyOf, monday, noon, photographed, rice, sam, tuesday } from './fixtures.ts';
import { subscribed } from './phone.ts';

export const lunch = {
  eatenAt: noon,
  mealType: 'lunch',
  source: 'photo',
  title: 'Rice and chicken',
  model: 'a-model',
  spread: 0.1,
  scale: 'a 26 cm plate',
  photos: [],
  foods: [rice, chicken, { ...rice, name: 'Oil', hidden: true }],
} as const;

const onMonday = [
  MealLogged.make({ meal: newMeal({ ...lunch, id: 'm-1' }) }),
  MealLogged.make({ meal: newMeal({ ...lunch, id: 'm-2', mealType: 'snack', foods: [rice] }) }),
  EstimateAsked.make({ readingId: 'r-1', mealId: 'p-1', aim: photographed('p-1').aim, eatenAt: noon, language: 'en' }),
  EstimateFailed.make({ readingId: 'r-1', reason: 'unavailable' }),
  MealPlanned.make({ plan: { ...planOf({ title: 'Lentils', totalKcal: 500 }), mealType: 'dinner' } }),
];
const onTuesday = [MealLogged.make({ meal: newMeal({ ...lunch, id: 'm-3' }) })];
/** It also dates the body, by the server's clock. */
const weighed = [WeighedIn.make({ at: noon, kg: 72 })];

const line = (said: Partial<ShoppingItem> & Pick<ShoppingItem, 'id' | 'name'>): ShoppingItem => ({
  quantity: null,
  alternative: null,
  checked: false,
  plannedFor: null,
  usedFor: null,
  batchId: null,
  weekId: null,
  ...said,
});
const lentils = { date: '2026-12-21', mealType: 'dinner', title: 'Lentils' } as const;
const toBuy = [
  ShoppingItemsAdded.make({
    items: [
      line({ id: 'i-1', name: 'Parsley' }),
      line({ id: 'i-2', name: 'Lentils', plannedFor: lentils }),
      line({ id: 'i-3', name: 'Carrots', plannedFor: lentils, weekId: 'w-1' }),
      line({ id: 'i-4', name: 'Milk' }),
    ],
  }),
  ShoppingItemChecked.make({ itemId: 'i-4', checked: true }),
];
const pinned = [
  FavoritePinned.make({ favorite: { ...copyOf('Rice'), id: 'f-1' } }),
  FavoritePinned.make({ favorite: { ...copyOf('Soup'), id: 'f-2' } }),
  FavoriteUsed.make({ favoriteId: 'f-2' }),
];

/** Two days with something on them for each write to change, a body and two lists, of someone who pays. */
export const hold = Effect.gen(function* () {
  yield* subscribed;
  const days = yield* Day;
  const bodies = yield* Body;
  const lists = yield* ShoppingList;
  const favorites = yield* Favorites;
  yield* days.import(monday, onMonday, { commandId: 'held' });
  yield* days.import(tuesday, onTuesday, { commandId: 'held' });
  yield* bodies.import(sam, weighed, { commandId: 'held' });
  yield* lists.import(sam, toBuy, { commandId: 'held' });
  yield* favorites.import(sam, pinned, { commandId: 'held' });

  // A sheet follows what it shows a moment later.
  const api = yield* GloupsApi.Client;
  yield* api.DaySheet.get(monday, { atLeast: { stream: `Day/${monday}`, version: onMonday.length } });
  yield* api.DaySheet.get(tuesday, { atLeast: { stream: `Day/${tuesday}`, version: onTuesday.length } });
  yield* api.BodySheet.get(sam, { atLeast: { stream: `Body/${sam}`, version: weighed.length } });
  yield* api.ShoppingSheet.get(sam, { atLeast: { stream: `ShoppingList/${sam}`, version: toBuy.length } });
  yield* api.FavoriteList.get(sam, { atLeast: { stream: `Favorites/${sam}`, version: pinned.length } });
  yield* api.Me.get(sam, { atLeast: { stream: `Account/${sam}`, version: 1 } });
});

/** What the server holds. */
export const onServer = Effect.gen(function* () {
  const days = yield* Day;
  const bodies = yield* Body;
  const lists = yield* ShoppingList;
  const favorites = yield* Favorites;
  return {
    monday: yield* days.get(monday),
    tuesday: yield* days.get(tuesday),
    body: yield* bodies.get(sam),
    shopping: yield* lists.get(sam),
    favorites: yield* favorites.get(sam),
  };
});
export type Held = Effect.Success<typeof onServer>;

interface Sheet<State> {
  readonly state: Option.Option<State>;
  readonly cursor: number;
}
/** What the sheets of all of it last said. */
export type Sheets = { readonly [K in keyof Held]: Sheet<Held[K]> };

/** What the phone shows of it, from its sheets and what waits. */
export const shownOver = ({ entries, sheets }: { readonly sheets: Sheets; readonly entries: readonly Entry[] }): Held => ({
  monday: shownDay({ day: monday, sheet: Option.some(sheets.monday), entries }),
  tuesday: shownDay({ day: tuesday, sheet: Option.some(sheets.tuesday), entries }),
  body: shownBody({ person: sam, sheet: Option.some(sheets.body), entries }),
  shopping: shownShopping({ person: sam, sheet: Option.some(sheets.shopping), entries }),
  favorites: shownFavorites({ person: sam, sheet: Option.some(sheets.favorites), entries }),
});

/** Without when each favourite was pinned: the server dates it as it hears of it. */
export const undated = (held: Held) => ({
  ...held,
  favorites: Arr.map(held.favorites.favorites, Struct.omit(['pinnedAt'])),
});
