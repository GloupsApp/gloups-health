import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { type Favorite, favoriteKcal, foodSuggestions, snapshot } from '../../src/rules/favorite.ts';
import { declared, type Serving } from '../../src/rules/meal.ts';

const serving = (name: string, kcal = 100): Serving => ({
  name,
  hidden: false,
  portion: {
    quantity: 1,
    unit: 'portion',
    grams: null,
    kcal,
    proteinG: 1,
    carbG: 1,
    fatG: 1,
    fiberG: 1,
    alcoholG: 0,
  },
});
const line = (id: string, name: string) => ({ id, ...declared(serving(name)) });
const meal = { id: 'meal-1', title: 'Déjeuner', items: [line('a', 'Riz'), line('b', 'Poulet')] };
const pinned = (name: string, id = 'fav-1'): Favorite => ({
  id,
  kind: 'food',
  title: name,
  items: [serving(name)],
  sourceMealId: null,
  sourceItemId: null,
});
const suggest = (favorites: Favorite[], recent: Serving[] = [], query = '') =>
  foodSuggestions({ pinned: favorites, recent, query });

describe('favoriteKcal', () => {
  it('rounds the sum, not each line', () => {
    expect(favoriteKcal([serving('a', 0.4), serving('b', 0.4), serving('c', 0.4)])).toBe(1);
  });
});

describe('snapshot', () => {
  it('pins a whole meal under its own title', () => {
    expect(snapshot(meal, null)).toEqual({
      kind: 'meal',
      title: 'Déjeuner',
      items: [serving('Riz'), serving('Poulet')],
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
    const found = suggest([pinned('Riz')], [serving('riz'), serving('Pomme')]);

    expect(Arr.map(found, ({ name }) => name)).toEqual(['Riz', 'Pomme']);
    expect(Arr.map(found, ({ favoriteId }) => favoriteId)).toEqual(['fav-1', null]);
  });

  it('filters pinned and recent foods by what was typed', () => {
    const found = suggest([pinned('Riz'), pinned('Pomme', 'fav-2')], [serving('Compote de pommes'), serving('Pain')], 'POM');
    expect(Arr.map(found, ({ name }) => name)).toEqual(['Pomme', 'Compote de pommes']);
  });

  it('skips a favourite left without lines, and one that is a whole meal', () => {
    expect(suggest([{ ...pinned('Riz'), items: [] }, { ...pinned('Pâtes'), kind: 'meal' }])).toEqual([]);
  });

  it('never suggests more than twenty-four foods', () => {
    const many = Array.from({ length: 40 }, (_, index) => `Aliment ${index}`);

    expect(suggest([], Arr.map(many, (name) => serving(name)))).toHaveLength(24);
    expect(suggest(Arr.map(many, (name) => pinned(name)))).toHaveLength(24);
  });
});
