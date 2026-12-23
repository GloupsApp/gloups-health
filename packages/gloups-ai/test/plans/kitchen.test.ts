import { describe, expect, it } from 'bun:test';
import { DEFAULT_KITCHEN } from '@gloups/domain/rules/kitchen';
import { Array as Arr, String as Str } from 'effect';

import { describeKitchen } from '../../src/plans/kitchen.ts';

const startingWith = (start: string) => (lines: readonly string[]) => Arr.filter(lines, Str.startsWith(start));

describe('describeKitchen', () => {
  it('writes an allergy as a rule covering sauces and toppings', () => {
    const lines = describeKitchen({ ...DEFAULT_KITCHEN, allergies: ['nuts', 'milk'] });
    expect(startingWith('Allergies')(lines)).toEqual([
      'Allergies et intolérances, à exclure de chaque ingrédient, sauce et garniture comprises: fruits à coque, lait et tous les produits laitiers.',
    ]);
  });

  it('tidies what was typed', () => {
    expect(describeKitchen({ ...DEFAULT_KITCHEN, dislikes: '  coriandre ' })).toContain("Elle n'aime pas: coriandre.");
  });

  it('says nothing of a diet with no rule, of no allergy, nor of blank dislikes', () => {
    expect(describeKitchen({ ...DEFAULT_KITCHEN, dislikes: '  ' })).toEqual([
      "Temps qu'elle veut passer en cuisine: facile: chaque plat se fait en moins de trente minutes, en cinq étapes au plus, sans technique difficile.",
      "Elle préfère les classiques: des plats qu'elle connaît.",
    ]);
  });
});
