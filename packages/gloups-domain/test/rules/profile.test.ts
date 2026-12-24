import { describe, expect, it } from '@effect/vitest';

import { lowestHealthyKg } from '../../src/rules/nutrition.ts';
import { goalRefusal, type Profile, profileBudget, savedProfile } from '../../src/rules/profile.ts';

const profile: Profile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 68,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
};
const floor = lowestHealthyKg(168);

describe('goalRefusal', () => {
  it('accepts an ordinary goal', () => {
    expect(goalRefusal(profile)).toBeNull();
  });

  it('refuses to lose from a weight already under the floor', () => {
    expect(goalRefusal({ ...profile, weightKg: floor - 1, targetWeightKg: null })).toBe('underweight');
  });

  it('refuses to lose towards a weight under the floor', () => {
    expect(goalRefusal({ ...profile, targetWeightKg: floor - 1 })).toBe('underweight');
  });

  it('refuses to lose during a pregnancy or while breastfeeding', () => {
    expect(goalRefusal({ ...profile, expecting: true })).toBe('expecting');
  });

  it('names the weight first when both apply', () => {
    expect(goalRefusal({ ...profile, expecting: true, targetWeightKg: floor - 1 })).toBe('underweight');
  });

  it('refuses nothing to someone maintaining or gaining', () => {
    expect(goalRefusal({ ...profile, goal: 'maintain', expecting: true, weightKg: floor - 1 })).toBeNull();
    expect(goalRefusal({ ...profile, goal: 'gain', expecting: true, weightKg: floor - 1 })).toBeNull();
  });
});

describe('savedProfile', () => {
  it('keeps no target for someone maintaining', () => {
    expect(savedProfile({ known: null, said: { ...profile, goal: 'maintain' } })?.targetWeightKg).toBeNull();
  });

  it('keeps a skipped moment once, and the rest as it was said', () => {
    expect(savedProfile({ known: profile, said: { skippedMoments: ['breakfast', 'breakfast'] } })).toEqual({
      ...profile,
      skippedMoments: ['breakfast'],
    });
  });
});

describe('profileBudget', () => {
  const now = Date.parse('2026-10-10T09:00:00.000Z');

  it('counts the correction and the watch’s ordinary day as the day screen does', () => {
    const plain = profileBudget({ profile, usualMovingKcal: null, adjustKcal: 0, now });
    const moved = profileBudget({ profile, usualMovingKcal: 300, adjustKcal: 100, now });

    // 1459 at rest and 547 for a light profile, less 275 a day for a quarter kilo a week.
    expect(plain).toMatchObject({ maintenanceKcal: 2006, baseKcal: 1731, proteinG: 109, safeRateKgPerWeek: 0.25 });
    expect(moved).toMatchObject({ maintenanceKcal: 1759, baseKcal: 1584 });
  });
});
