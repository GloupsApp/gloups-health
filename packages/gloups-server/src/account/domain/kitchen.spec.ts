import { describe, expect, it } from 'bun:test';
import { Array as Arr, Option, String as Str } from 'effect';
import type { Kitchen } from '@gloups/contracts';
import { describeKitchen, normalizeKitchen } from './kitchen';

const kitchen: Kitchen = {
  equipment: ['oven', 'oven'],
  household: 2,
  diet: 'omnivore',
  allergies: ['nuts', 'nuts'],
  dislikes: '  coriandre  ',
  pantry: ['Sel', 'sel'],
  cookingLevel: 'easy',
  novelty: false,
};

describe('normalizeKitchen', () => {
  it('removes repeats and tidies what was typed', () => {
    expect(normalizeKitchen(kitchen)).toMatchObject({
      equipment: ['oven'],
      allergies: ['nuts'],
      dislikes: 'coriandre',
      pantry: ['sel'],
    });
  });
});

describe('describeKitchen', () => {
  it('writes an allergy as a rule covering sauces and toppings', () => {
    const allergy = Option.getOrUndefined(
      Arr.findFirst(describeKitchen(kitchen, { equipment: false }), Str.startsWith('Allergies')),
    );

    expect(allergy).toContain('sauce et garniture comprises');
    expect(allergy).toContain('fruits à coque');
  });

  it('says nothing of a diet with no rule, or of a kitchen not asked for', () => {
    const lines = describeKitchen(kitchen, { equipment: false });

    expect(Arr.some(lines, Str.startsWith('Régime'))).toBe(false);
    expect(Arr.some(lines, Str.startsWith('Sa cuisine'))).toBe(false);
  });
});
