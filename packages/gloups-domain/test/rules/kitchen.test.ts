import { describe, expect, it } from '@effect/vitest';

import { DEFAULT_KITCHEN, normalizeKitchen, normalizePantry } from '../../src/rules/kitchen.ts';

describe('normalizeKitchen', () => {
  it('removes repeats and tidies what was typed', () => {
    const kitchen = {
      ...DEFAULT_KITCHEN,
      equipment: ['oven', 'oven'],
      allergies: ['nuts', 'nuts'],
      dislikes: '  coriandre  ',
    } as const;

    expect(normalizeKitchen(kitchen)).toEqual({
      ...DEFAULT_KITCHEN,
      equipment: ['oven'],
      allergies: ['nuts'],
      dislikes: 'coriandre',
    });
  });
});

describe('normalizePantry', () => {
  it('keeps each thing once, whatever its case or the spaces around it', () => {
    expect(normalizePantry(['Sel', 'sel', ' Riz '])).toEqual(['sel', 'riz']);
  });
});
