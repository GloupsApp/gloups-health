import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { frequentHabits, frequentMeals, matchingHabits, type PastMeal } from '../../src/rules/habits.ts';

const item = (name: string, kcal: number) => ({
  name,
  quantity: 20,
  unit: 'g',
  kcal,
  proteinG: 2,
  carbG: 16,
  fatG: 1,
  fiberG: 1.5,
});

const chocolate: PastMeal = {
  title: 'Chocolat chaud au lait demi-écrémé',
  items: [item('Chocolat en poudre Nesquik', 78), item('Lait demi-écrémé', 110)],
};

const painAuChocolat: PastMeal = {
  title: 'Pain au chocolat',
  items: [item('Pain au chocolat', 280)],
};

describe('matchingHabits', () => {
  it('recognises a habit from the few words the person actually types', () => {
    const habits = matchingHabits([chocolate, painAuChocolat], 'un chocolat chaud');

    expect(habits).toHaveLength(1);
    expect(habits[0]?.title).toBe('Chocolat chaud au lait demi-écrémé');
    expect(Arr.map(habits[0]?.items ?? [], (line) => line.name)).toEqual([
      'Chocolat en poudre Nesquik',
      'Lait demi-écrémé',
    ]);
  });

  it('counts how often the same meal comes back and keeps the latest values', () => {
    const older = { ...chocolate, items: [item('Chocolat en poudre Nesquik', 60)] };
    const habits = matchingHabits([chocolate, older, older], 'chocolat chaud');

    expect(habits[0]?.times).toBe(3);
    expect(habits[0]?.items[0]?.kcal).toBe(78);
  });

  it('ignores a dish that merely shares a word', () => {
    expect(matchingHabits([painAuChocolat], 'un chocolat chaud')).toEqual([]);
  });

  it('finds the habit from the brand the person buys, not only the dish', () => {
    const habits = matchingHabits([chocolate, painAuChocolat], 'nesquik');

    expect(habits).toHaveLength(1);
    expect(habits[0]?.title).toBe('Chocolat chaud au lait demi-écrémé');
  });

  it('says nothing when the sentence carries no usable word', () => {
    expect(matchingHabits([chocolate], 'avec des trucs')).toEqual([]);
  });
});

describe('frequentHabits', () => {
  it('keeps what comes back, the commonest first, with the latest values', () => {
    const older = { ...chocolate, items: [item('Chocolat en poudre Nesquik', 60)] };
    const soup: PastMeal = { title: 'Soupe', items: [item('Soupe', 90)] };
    const habits = frequentHabits([soup, chocolate, painAuChocolat, older, soup, older]);

    expect(Arr.map(habits, ({ title, times }) => [title, times])).toEqual([
      ['Chocolat chaud au lait demi-écrémé', 3],
      ['Soupe', 2],
    ]);
    expect(habits[0]?.items[0]?.kcal).toBe(78);
  });

  it('makes no habit of titles that say nothing of the food', () => {
    expect(frequentHabits([{ title: 'Le midi', items: [] }, { title: 'Avec', items: [] }])).toEqual([]);
  });
});

describe('frequentMeals', () => {
  const meal = (id: string, title: string) => ({ id, title, totalKcal: 100 });

  it('counts titles alike whatever their spelling, keeping the newest id', () => {
    expect(frequentMeals([meal('new', 'Pâtes, sauce!'), meal('old', 'pâtes sauce')], 4)).toEqual([
      { id: 'new', title: 'Pâtes, sauce!', totalKcal: 100, times: 2 },
    ]);
  });

  it('leaves out what was eaten only once, and keeps the commonest first', () => {
    const recent = [meal('a', 'Soupe'), meal('b', 'Riz'), meal('c', 'Riz'), meal('d', 'Riz'), meal('e', 'Soupe'), meal('f', 'Pomme')];

    expect(Arr.map(frequentMeals(recent, 4), ({ title }) => title)).toEqual(['Riz', 'Soupe']);
  });
});
