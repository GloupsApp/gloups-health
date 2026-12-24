import * as Arr from 'effect/Array';

import { BatchConfirmed } from '../Kitchen/ConfirmBatch.command.ts';
import type { Cooking } from '../Kitchen/Cooking.aggregate.ts';
import { BatchDrafted } from '../Kitchen/DraftBatch.command.ts';
import type { Favorites } from '../Kitchen/Favorites.aggregate.ts';
import { FavoritePinned } from '../Kitchen/PinFavorite.command.ts';
import { PantrySet } from '../Kitchen/ChangePantry.command.ts';
import type { ShoppingList } from '../Kitchen/ShoppingList.aggregate.ts';
import { ShoppingItemsAdded } from '../Kitchen/StockUp.command.ts';
import { FavoriteUsed } from '../Kitchen/UseFavorite.command.ts';
import type { PersonId } from '../Person.id.ts';
import { lineNames } from './meals.ts';
import type { Person } from './PersonRows.ts';
import { type History, inTime, LANGUAGE } from './told.ts';

export function shoppingHistory(person: Person): History<'ShoppingList', typeof ShoppingList, PersonId> {
  const { plannedMeal, shoppingItem, user } = person;
  const plans = new Map(
    Arr.map(plannedMeal, ({ date, id, mealType, title }) => [id, { date, mealType, title }] as const),
  );
  const pantry = user.pantry ?? [];
  return {
    aggregate: 'ShoppingList',
    id: user.id,
    events: inTime([
      ...(pantry.length === 0 ? [] : [{ event: PantrySet.make({ pantry }), at: user.createdAt }]),
      ...Arr.map(shoppingItem, ({ createdAt: at, plannedMealId, userId: _user, ...line }) => ({
        event: ShoppingItemsAdded.make({
          items: [{ ...line, plannedFor: plans.get(plannedMealId ?? '') ?? null, weekId: null }],
        }),
        at,
      })),
    ]),
  };
}

export function favoritesHistory(person: Person): History<'Favorites', typeof Favorites, PersonId> {
  const names = lineNames(person);
  return {
    aggregate: 'Favorites',
    id: person.user.id,
    events: inTime(
      Arr.flatMap(person.favorite, ({ createdAt: at, id, items, kind, sourceItemId, sourceMealId, title, uses }) => {
        const favorite = {
          id,
          kind,
          title,
          items: Arr.map(items, ({ hidden, name, ...portion }) => ({ name, hidden, portion })),
          sourceMealId,
          // The lines have new names, and the star of a food is found by them.
          sourceItemId: sourceItemId === null ? null : (names.get(sourceItemId) ?? sourceItemId),
        };
        return [
          { event: FavoritePinned.make({ favorite }), at },
          ...(uses <= 0 ? [] : Arr.makeBy(uses, () => ({ event: FavoriteUsed.make({ favoriteId: id }), at }))),
        ];
      }),
    ),
  };
}

export function cookingHistory(person: Person): History<'Cooking', typeof Cooking, PersonId> {
  return {
    aggregate: 'Cooking',
    id: person.user.id,
    events: inTime(
      Arr.flatMap(
        person.batchCook,
        ({ boxes, confirmed, cookDate, createdAt: at, id, inBox, minutes, people, plan, slots }) => {
          const batch = {
            id,
            writtenBy: id,
            cookDate,
            slots: slots.length > 0 ? slots : Arr.map(boxes, ({ date, mealType }) => ({ date, mealType })),
            people,
            inBox,
            minutes,
            ...plan,
            boxes,
          };
          return [
            { event: BatchDrafted.make({ batch }), at },
            ...(confirmed ? [{ event: BatchConfirmed.make({ batch, language: LANGUAGE }), at }] : []),
          ];
        },
      ),
    ),
  };
}
