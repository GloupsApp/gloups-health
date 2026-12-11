import { describe, expect, it } from 'bun:test';
import type { Favorite, FavoriteLine } from '@gloups/contracts';
import { Array as Arr } from 'effect';
import { foodSuggestions, snapshot, totalKcal, type MealLine } from './favorite';

const line = (name: string, kcal = 100): FavoriteLine => ({
  name,
  quantity: 1,
  unit: 'portion',
  grams: null,
  hidden: false,
  kcal,
  proteinG: 1,
  carbG: 1,
  fatG: 1,
  fiberG: 1,
  alcoholG: 0,
});
const mealLine = (id: string, name: string, kcal = 100): MealLine => ({ ...line(name, kcal), id });
const meal = { id: 'meal-1', title: 'Déjeuner', items: [mealLine('a', 'Riz', 150.4), mealLine('b', 'Poulet', 200.3)] };
const pinned = (name: string, id = 'fav-1') =>
  ({ id, kind: 'food', title: name, totalKcal: 100, items: [line(name)] }) as Favorite;

describe('totalKcal', () => {
  it('rounds the sum, not each line', () => {
    expect(totalKcal([line('a', 0.4), line('b', 0.4), line('c', 0.4)])).toBe(1);
  });
});

describe('snapshot', () => {
  it('pins a whole meal under its own title', () => {
    expect(snapshot(meal, undefined)).toMatchObject({
      kind: 'meal',
      title: 'Déjeuner',
      totalKcal: 351,
      sourceMealId: 'meal-1',
      sourceItemId: null,
    });
  });

  it('pins one food under its own name', () => {
    expect(snapshot(meal, 'b')).toMatchObject({ kind: 'food', title: 'Poulet', sourceItemId: 'b' });
  });

  it('keeps a copy without the id of the line it came from', () => {
    expect(snapshot(meal, 'b')?.items[0]).not.toHaveProperty('id');
  });

  it('answers null for a food not on that meal', () => {
    expect(snapshot(meal, 'missing')).toBeNull();
  });
});

describe('foodSuggestions', () => {
  it('puts pinned foods first, one line per food whatever its case', () => {
    const found = foodSuggestions([pinned('Riz')], [line('riz'), line('Pomme')], undefined);

    expect(Arr.map(found, ({ name }) => name)).toEqual(['Riz', 'Pomme']);
    expect(Arr.map(found, ({ favoriteId }) => favoriteId)).toEqual(['fav-1', null]);
  });

  it('filters pinned foods by what was typed', () => {
    expect(Arr.map(foodSuggestions([pinned('Riz'), pinned('Pomme', 'fav-2')], [], 'POM'), ({ name }) => name)).toEqual([
      'Pomme',
    ]);
  });

  it('skips a favourite left without lines', () => {
    expect(foodSuggestions([{ ...pinned('Riz'), items: [] }], [], undefined)).toEqual([]);
  });

  it('never suggests more than twenty-four foods', () => {
    const recent = Array.from({ length: 40 }, (_, index) => line(`Aliment ${index}`));

    expect(foodSuggestions([], recent, undefined)).toHaveLength(24);
  });
});
