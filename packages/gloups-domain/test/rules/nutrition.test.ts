import { describe, expect, it } from '@effect/vitest';

import {
  ageFromBirthYear,
  computeBasalMetabolicRate,
  computeDailyBudget,
  KCAL_PER_KG,
  macroTargets,
  safeGainKgPerWeek,
  safeRateKgPerWeek,
} from '../../src/rules/nutrition.ts';

describe('computeBasalMetabolicRate', () => {
  it('applies Mifflin-St Jeor for a male body', () => {
    expect(
      computeBasalMetabolicRate({ sex: 'male', ageYears: 34, heightCm: 180, weightKg: 75 }),
    ).toBe(1710);
  });

  it('applies Mifflin-St Jeor for a female body', () => {
    expect(
      computeBasalMetabolicRate({ sex: 'female', ageYears: 34, heightCm: 165, weightKg: 60 }),
    ).toBe(1300);
  });
});

describe('computeDailyBudget', () => {
  const body = { sex: 'male', ageYears: 34, heightCm: 180, weightKg: 75 } as const;

  it('applies the activity multiplier and the loss deficit', () => {
    const budget = computeDailyBudget({
      body,
      activityLevel: 'moderate',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });
    expect(budget.baseKcal).toBe(2101);
    expect(budget.proteinG).toBe(120);
    expect(budget.fatG).toBe(70);
    expect(budget.carbG).toBe(248);
  });

  it('sets protein on the weight being aimed at, not the one carried', () => {
    const budget = computeDailyBudget({
      body,
      activityLevel: 'moderate',
      goal: 'lose',
      rateKgPerWeek: 0.5,
      targetWeightKg: 68,
    });

    expect(budget.proteinG).toBe(109);
  });

  it('sets protein on the weight of a BMI of 25 when no target is given', () => {
    const budget = computeDailyBudget({
      body: { sex: 'female', ageYears: 40, heightCm: 165, weightKg: 120 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });

    // 1.6 g on the 68 kg of a BMI of 25, not on the 120 kg carried.
    expect(budget.proteinG).toBe(109);
  });

  it('keeps fat above what a body needs even on a small budget', () => {
    const budget = computeDailyBudget({
      body: { sex: 'male', ageYears: 30, heightCm: 190, weightKg: 100 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 1,
    });

    // Thirty percent of the 1500 floor would be 50 g; 0.6 g on a reference 90 kg asks for 54.
    expect(budget.fatG).toBe(54);
  });

  it('sets the fat floor on the weight being aimed at, so carbohydrates keep a share', () => {
    const budget = computeDailyBudget({
      body: { sex: 'female', ageYears: 40, heightCm: 165, weightKg: 120 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 0.5,
      targetWeightKg: 75,
    });

    // 0.6 g on 75 kg is 45 g, under thirty percent of the day, which sets it.
    expect(budget.fatG).toBe(56);
    expect(budget.carbG).toBeGreaterThan(150);
  });

  it('asks less of a woman than of a man before it stops', () => {
    const woman = computeDailyBudget({
      body: { sex: 'female', ageYears: 60, heightCm: 150, weightKg: 50 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 1.5,
    });
    const man = computeDailyBudget({
      body: { sex: 'male', ageYears: 60, heightCm: 150, weightKg: 50 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 1.5,
    });

    expect(woman.baseKcal).toBe(1200);
    expect(man.baseKcal).toBe(1500);
  });

  it('never drops the base budget below 1200 kcal', () => {
    const budget = computeDailyBudget({
      body: { sex: 'female', ageYears: 60, heightCm: 150, weightKg: 50 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 1,
    });
    expect(budget.baseKcal).toBe(1200);
  });

  it('leaves the maintenance budget untouched', () => {
    const budget = computeDailyBudget({
      body,
      activityLevel: 'moderate',
      goal: 'maintain',
      rateKgPerWeek: 0,
    });
    expect(budget.baseKcal).toBe(2651);
  });

  it('scales the fibre target with the budget, never under what an adult needs', () => {
    const big = computeDailyBudget({
      body: { sex: 'male', ageYears: 30, heightCm: 180, weightKg: 80 },
      activityLevel: 'athlete',
      goal: 'gain',
      rateKgPerWeek: 0.25,
    });
    const small = computeDailyBudget({
      body: { sex: 'female', ageYears: 60, heightCm: 155, weightKg: 50 },
      activityLevel: 'sedentary',
      goal: 'lose',
      rateKgPerWeek: 0.5,
    });

    expect(big.baseKcal).toBe(3657);
    expect(big.fiberG).toBe(51);
    // 1200 kcal would only ask 17 g; the floor keeps it at the 30 g ANSES asks.
    expect(small.baseKcal).toBe(1200);
    expect(small.fiberG).toBe(30);
  });
});

describe('safeRateKgPerWeek', () => {
  it('holds the deficit inside a quarter of what the person spends', () => {
    // A quarter of 1630 is 408 a day, 2851 a week: a bit over a third of a kilo.
    expect(safeRateKgPerWeek(1630)).toBe(0.25);
    expect(safeRateKgPerWeek(2200)).toBe(0.5);
    expect(safeRateKgPerWeek(3300)).toBe(0.75);
  });

  it('never suggests standing still', () => {
    expect(safeRateKgPerWeek(900)).toBe(0.25);
  });
});

describe('safeGainKgPerWeek', () => {
  it('holds a gain inside half a percent of the weight a week', () => {
    expect(safeGainKgPerWeek(60)).toBe(0.25);
    expect(safeGainKgPerWeek(100)).toBe(0.5);
    expect(safeGainKgPerWeek(150)).toBe(0.75);
  });

  it('never suggests standing still', () => {
    expect(safeGainKgPerWeek(45)).toBe(0.25);
  });
});

describe('macroTargets within the budget', () => {
  const body = { sex: 'male' as const, ageYears: 40, heightCm: 180, weightKg: 120 };

  it('keeps the macros inside a small budget', () => {
    const macros = macroTargets(1200, body, 110);
    expect(macros.carbG).toBe(0);
    expect(macros.proteinG * 4 + macros.fatG * 9 + macros.carbG * 4).toBeLessThanOrEqual(1200 + 4);
  });

  it('asks nothing of a budget already gone', () => {
    expect(macroTargets(-200, body, 110)).toMatchObject({ proteinG: 0, carbG: 0, fatG: 0 });
  });

  it('leaves an ordinary budget as it was', () => {
    const macros = macroTargets(2400, body, null);
    expect(macros.carbG).toBeGreaterThan(0);
    expect(macros.proteinG * 4 + macros.fatG * 9 + macros.carbG * 4).toBeLessThanOrEqual(2400 + 4);
  });
});

describe('safeRateKgPerWeek on nothing', () => {
  it('offers no rate without a maintenance to take it from', () => {
    expect(safeRateKgPerWeek(0)).toBe(0);
    expect(safeRateKgPerWeek(Number.NaN)).toBe(0);
  });
});

describe('ageFromBirthYear', () => {
  it('reads the year in UTC, wherever it runs', () => {
    expect(ageFromBirthYear(1990, Date.parse('2026-12-31T23:30:00.000Z'))).toBe(36);
    expect(ageFromBirthYear(1990, Date.parse('2027-01-01T00:30:00.000Z'))).toBe(37);
  });
});

describe('KCAL_PER_KG', () => {
  it('is the 7700 kcal a kilo of fat is worth', () => {
    expect(KCAL_PER_KG).toBe(7700);
  });
});
