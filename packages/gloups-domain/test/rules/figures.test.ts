import { describe, expect, it } from '@effect/vitest';
import * as Num from 'effect/Number';

import {
  ageFromBirthYear,
  computeBasalMetabolicRate,
  computeDailyBudget,
  computeDayObjective,
  macroTargets,
} from '../../src/rules/nutrition.ts';
import { project, projectRange, weightTrend } from '../../src/rules/progress.ts';

// One profile read by the profile screen (computeDailyBudget), Today
// (computeDayObjective) and Progrès (weightTrend, projectRange).
const now = Date.parse('2026-10-10T09:00:00.000Z');
const body = { sex: 'male' as const, ageYears: ageFromBirthYear(1996, now), heightCm: 175, weightKg: 75 };
const plan = { activityLevel: 'light' as const, goal: 'lose' as const, rateKgPerWeek: 0.5 };
const weighIns = [
  { date: '2026-09-19', kg: 76.1 },
  { date: '2026-09-23', kg: 75.9 },
  { date: '2026-09-27', kg: 75.6 },
  { date: '2026-10-01', kg: 75.6 },
  { date: '2026-10-05', kg: 75.3 },
  { date: '2026-10-09', kg: 75 },
];

const today = (adjustKcal: number) =>
  computeDayObjective({
    sex: body.sex,
    basalMetabolicRate: computeBasalMetabolicRate(body),
    ...plan,
    measuredKcal: null,
    usualMovingKcal: null,
    adjustKcal,
  });

describe('the sample profile, on every screen', () => {
  it('shows one objective, one expenditure and one deficit', () => {
    const profile = computeDailyBudget({ body, ...plan, targetWeightKg: 70 });
    const day = today(0);

    expect(profile).toMatchObject({ baseKcal: 1786, maintenanceKcal: 2336 });
    expect(day.baseKcal + day.activeKcal).toBe(1786);
    expect(day.restingKcal + day.movingKcal).toBe(2336);
    expect(day.deltaKcal).toBe(-550);
  });

  it('counts the fortnight review in the profile as Today does, macros included', () => {
    const profile = computeDailyBudget({ body, ...plan, targetWeightKg: 70, adjustKcal: -100 });
    const day = today(-100);

    expect(profile.baseKcal).toBe(1686);
    expect(day.baseKcal + day.activeKcal).toBe(1686);
    expect(profile).toMatchObject({ proteinG: 112, carbG: 184, fatG: 56 });
    expect(macroTargets(day.baseKcal + day.activeKcal, body, 70)).toEqual({
      proteinG: profile.proteinG,
      carbG: profile.carbG,
      fatG: profile.fatG,
      fiberG: profile.fiberG,
    });
  });

  it('dates the chosen pace and the measured one through the same projection', () => {
    // The profile: half a kilo a week from the latest weigh-in, slowing as the body lightens.
    expect(project(75, -0.5, 70, 'light', now)?.onDate).toBe('2026-12-24');

    // Progrès: the trend the scale actually draws.
    const trend = weightTrend(weighIns)!;
    expect(trend.ratePerWeekKg).toBe(-0.36);
    expect(Num.round(trend.kg, 1)).toBe(75.1);
    expect(
      projectRange({ kg: trend.kg, ratePerWeekKg: trend.ratePerWeekKg, rateErrorKg: trend.rateErrorKg, targetKg: 70, activityLevel: 'light', from: now }),
    ).toEqual({ onDate: '2027-01-26', earliest: '2027-01-17', latest: '2027-02-06' });
  });
});
