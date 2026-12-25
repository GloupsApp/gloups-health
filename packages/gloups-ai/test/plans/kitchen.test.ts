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

  /** The lines of today, word for word: a diet is a rule the model is held to. */
  it.each([
    ['omnivore', []],
    ['flexitarian', ['Régime: flexitarien: surtout végétal, viande au plus deux fois par semaine.']],
    ['pescatarian', ['Régime: pescetarien: poisson et fruits de mer oui, jamais de viande.']],
    ['vegetarian', ['Régime: végétarien: ni viande ni poisson, ni gélatine.']],
    ['vegan', ['Régime: végétalien: aucun produit animal, ni œuf, ni lait, ni miel.']],
    ['halal', ["Régime: halal: jamais de porc ni d'alcool, viande halal."]],
  ] as const)('writes a %s diet as its rule', (diet, expected) => {
    expect(startingWith('Régime')(describeKitchen({ ...DEFAULT_KITCHEN, diet }))).toEqual([...expected]);
  });

  it.each([
    [
      'express',
      'express: chaque plat se fait en moins de quinze minutes, en quatre étapes au plus, avec des gestes simples et peu de vaisselle.',
    ],
    ['easy', 'facile: chaque plat se fait en moins de trente minutes, en cinq étapes au plus, sans technique difficile.'],
    [
      'keen',
      "aime cuisiner: un plat peut prendre jusqu'à une heure et huit étapes, et une technique un peu plus poussée est bienvenue.",
    ],
  ] as const)('says how long someone %s cooks for', (cookingLevel, expected) => {
    const [first] = describeKitchen({ ...DEFAULT_KITCHEN, cookingLevel });
    expect(first).toBe(`Temps qu'elle veut passer en cuisine: ${expected}`);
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
