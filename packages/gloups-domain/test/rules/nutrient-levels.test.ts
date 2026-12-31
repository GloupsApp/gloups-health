import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';

import { assessNutrients, type NutrientInput } from '../../src/rules/nutrient-levels.ts';

const nutella: NutrientInput = {
  energyKcal: 539,
  sugars: 56.3,
  saturatedFat: 10.6,
  fat: 30.9,
  salt: 0.107,
  fiber: 0,
  protein: 6.3,
  beverage: false,
};

const find = (input: NutrientInput, key: string) =>
  Option.getOrUndefined(Arr.findFirst(assessNutrients(input), (finding) => finding.key === key));

describe('assessNutrients', () => {
  it('calls out what is too high and credits what is low', () => {
    expect(find(nutella, 'sugars')).toMatchObject({ level: 'high', tone: 'bad' });
    expect(find(nutella, 'saturatedFat')).toMatchObject({ level: 'high', tone: 'bad' });
    expect(find(nutella, 'salt')).toMatchObject({ level: 'low', tone: 'good' });
  });

  it('puts the faults before the merits', () => {
    // Calories, sugars, saturated fat and fat all over the line; only salt for it.
    expect(Arr.map(assessNutrients(nutella), (finding) => finding.key)).toEqual([
      'energy',
      'sugars',
      'saturatedFat',
      'fat',
      'salt',
    ]);
    expect(assessNutrients(nutella).at(-1)?.tone).toBe('good');
  });

  it('never counts a missing fibre or protein against a product', () => {
    const oil: NutrientInput = {
      energyKcal: 900,
      sugars: 0,
      saturatedFat: 14,
      fat: 100,
      salt: 0,
      fiber: 0,
      protein: 0,
      beverage: false,
    };

    expect(Arr.some(assessNutrients(oil), (finding) => finding.key === 'fiber')).toBe(false);
    expect(Arr.some(assessNutrients(oil), (finding) => finding.key === 'protein')).toBe(false);
  });

  it('judges a drink on half the thresholds', () => {
    const juice: NutrientInput = {
      energyKcal: 45,
      sugars: 10,
      saturatedFat: 0,
      fat: 0,
      salt: 0,
      fiber: null,
      protein: null,
      beverage: true,
    };

    // Ten grams of sugar is moderate in a food and nearly the ceiling in a drink.
    expect(find(juice, 'sugars')).toMatchObject({ level: 'moderate' });
    expect(find({ ...juice, sugars: 12 }, 'sugars')).toMatchObject({ level: 'high' });
    expect(find({ ...juice, beverage: false, sugars: 12 }, 'sugars')).toMatchObject({
      level: 'moderate',
    });
  });

  it('credits fibre and protein at the levels the EU lets a label claim', () => {
    const lentils: NutrientInput = {
      energyKcal: 116,
      sugars: 1.8,
      saturatedFat: 0.1,
      fat: 0.4,
      salt: 0.01,
      fiber: 7.9,
      protein: 9,
      beverage: false,
    };

    expect(find(lentils, 'fiber')).toMatchObject({ level: 'high', tone: 'good' });
    // 9 g of protein on 116 kcal is 31% of the energy.
    expect(find(lentils, 'protein')).toMatchObject({ level: 'high', tone: 'good' });
  });

  it('says nothing about a nutrient the label never declared', () => {
    const sparse: NutrientInput = {
      energyKcal: 200,
      sugars: null,
      saturatedFat: null,
      fat: null,
      salt: null,
      fiber: null,
      protein: null,
      beverage: false,
    };

    expect(Arr.map(assessNutrients(sparse), (finding) => finding.key)).toEqual(['energy']);
  });
});
