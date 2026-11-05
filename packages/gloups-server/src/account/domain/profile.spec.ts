import { describe, expect, it } from 'bun:test';
import { lowestHealthyKg } from '@gloups/contracts';
import { fromStored, goalRefusal, toStored, type ProfileInput } from './profile';

const input: ProfileInput = {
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
    expect(goalRefusal(input)).toBeNull();
  });

  it('refuses to lose from a weight already under the floor', () => {
    expect(goalRefusal({ ...input, weightKg: floor - 1, targetWeightKg: null })).toBe('underweight');
  });

  it('refuses to lose towards a weight under the floor', () => {
    expect(goalRefusal({ ...input, targetWeightKg: floor - 1 })).toBe('underweight');
  });

  it('refuses to lose during a pregnancy or while breastfeeding', () => {
    expect(goalRefusal({ ...input, expecting: true })).toBe('expecting');
  });

  it('names the weight first when both apply', () => {
    expect(goalRefusal({ ...input, expecting: true, targetWeightKg: floor - 1 })).toBe('underweight');
  });

  it('refuses nothing to someone maintaining or gaining', () => {
    expect(goalRefusal({ ...input, goal: 'maintain', expecting: true, weightKg: floor - 1 })).toBeNull();
    expect(goalRefusal({ ...input, goal: 'gain', expecting: true, weightKg: floor - 1 })).toBeNull();
  });
});

describe('toStored', () => {
  it('keeps no target for someone maintaining', () => {
    expect(toStored({ ...input, goal: 'maintain' }).targetWeightKg).toBeNull();
  });

  it('keeps a skipped moment once', () => {
    expect(toStored({ ...input, skippedMoments: ['breakfast', 'breakfast'] }).skippedMoments).toEqual(['BREAKFAST']);
  });

  it('reads back what it wrote', () => {
    expect(fromStored(toStored(input))).toEqual(input);
  });
});
