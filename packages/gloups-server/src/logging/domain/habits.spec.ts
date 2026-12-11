import { describe, expect, it } from 'bun:test';
import { Array as Arr } from 'effect';
import { describeHabits, matchingHabits, type PastMeal } from './habits';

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
    expect(habits[0].title).toBe('Chocolat chaud au lait demi-écrémé');
    expect(Arr.map(habits[0].items, (line) => line.name)).toEqual([
      'Chocolat en poudre Nesquik',
      'Lait demi-écrémé',
    ]);
  });

  it('counts how often the same meal comes back and keeps the latest values', () => {
    const older = { ...chocolate, items: [item('Chocolat en poudre Nesquik', 60)] };
    const habits = matchingHabits([chocolate, older, older], 'chocolat chaud');

    expect(habits[0].times).toBe(3);
    expect(habits[0].items[0].kcal).toBe(78);
  });

  it('ignores a dish that merely shares a word', () => {
    expect(matchingHabits([painAuChocolat], 'un chocolat chaud')).toEqual([]);
  });

  it('finds the habit from the brand the person buys, not only the dish', () => {
    const habits = matchingHabits([chocolate, painAuChocolat], 'nesquik');

    expect(habits).toHaveLength(1);
    expect(habits[0].title).toBe('Chocolat chaud au lait demi-écrémé');
  });

  it('says nothing when the sentence carries no usable word', () => {
    expect(matchingHabits([chocolate], 'avec des trucs')).toEqual([]);
  });
});

describe('describeHabits', () => {
  it('writes each remembered line with the values already accepted', () => {
    const text = describeHabits(matchingHabits([chocolate, chocolate], 'chocolat chaud'));

    expect(text).toContain('Chocolat chaud au lait demi-écrémé (2 fois)');
    expect(text).toContain('Chocolat en poudre Nesquik: 20 g, 78 kcal');
    expect(text).toContain('1.5 g de fibres');
  });
});
