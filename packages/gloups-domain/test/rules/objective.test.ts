import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { addDays } from '../../src/rules/calendar.ts';
import { computeDayObjective, type ObjectiveInput, usualActivity } from '../../src/rules/nutrition.ts';

const base: ObjectiveInput = {
  sex: 'male',
  basalMetabolicRate: 1750,
  activityLevel: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.5,
  measuredKcal: null,
  usualMovingKcal: null,
};

describe('computeDayObjective', () => {
  it('falls back on the profile when no watch followed the fortnight', () => {
    // 1750 x 1.55 = 2712, minus 550 for half a kilo a week.
    expect(computeDayObjective(base)).toMatchObject({
      baseKcal: 2163,
      activeKcal: 0,
      restingKcal: 1750,
      movingKcal: 963,
      usualMovingKcal: 963,
      usualSource: 'profile',
      untilRaiseKcal: 0,
      deltaKcal: -550,
      source: 'estimated',
    });
  });

  it('reads the ordinary day from the watch once it knows one', () => {
    const objective = computeDayObjective({ ...base, usualMovingKcal: 410 });

    expect(objective.baseKcal + objective.activeKcal).toBe(1750 + 410 - 550);
    expect(objective).toMatchObject({ usualSource: 'watch', untilRaiseKcal: 410 });
  });

  it('keeps the usual day until the watch has gone past all of it', () => {
    const objective = computeDayObjective({ ...base, usualMovingKcal: 410, measuredKcal: 290 });

    expect(objective.baseKcal + objective.activeKcal).toBe(1610);
    expect(objective).toMatchObject({ activeKcal: 0, activeDoneKcal: 290, untilRaiseKcal: 120, source: 'estimated' });
  });

  it('pays back half of what the watch sees beyond the usual day', () => {
    const objective = computeDayObjective({ ...base, usualMovingKcal: 410, measuredKcal: 590 });

    expect(objective.baseKcal + objective.activeKcal).toBe(1700);
    expect(objective).toMatchObject({ movingKcal: 500, untilRaiseKcal: 0, source: 'measured' });
  });

  it('measures a watch day against the profile while the fortnight is too short', () => {
    const objective = computeDayObjective({ ...base, measuredKcal: 1210 });

    // 963 plus half of what 1210 adds to it, minus 550: 2287, not 2163 + 1210.
    expect(objective.baseKcal + objective.activeKcal).toBe(2287);
    expect(objective).toMatchObject({ activeKcal: 1087, untilRaiseKcal: 0, source: 'measured' });
  });

  it('carries what the scale has corrected', () => {
    const objective = computeDayObjective({ ...base, adjustKcal: -150 });

    expect(objective).toMatchObject({ baseKcal: 2013, adjustKcal: -150 });
  });

  it('adds up to its own total, part by part', () => {
    for (let bmr = 1700; bmr < 2400; bmr += 7) {
      for (const rateKgPerWeek of [0.25, 0.5, 0.75]) {
        const objective = computeDayObjective({ ...base, basalMetabolicRate: bmr, rateKgPerWeek });

        expect(objective.restingKcal + objective.movingKcal + objective.deltaKcal).toBe(
          objective.baseKcal + objective.activeKcal,
        );
      }
    }
  });

  it('adds what the watch earned on top of the floor', () => {
    // 1750 + 410 - 1100 sits under the 1500 floor; 200 past the usual day still pays 100.
    const objective = computeDayObjective({ ...base, rateKgPerWeek: 1, usualMovingKcal: 410, measuredKcal: 610 });

    expect(objective.baseKcal + objective.activeKcal).toBe(1600);
  });

  it('never shows a moving share larger than the day', () => {
    // A long usual day and a deep scale correction: the floor plus 200 earned is the whole day.
    const objective = computeDayObjective({ ...base, usualMovingKcal: 2000, measuredKcal: 2400, adjustKcal: -2500 });

    expect(objective).toMatchObject({ baseKcal: 0, activeKcal: 1700 });
  });

  it('never prescribes a day under the floor', () => {
    const objective = computeDayObjective({ ...base, rateKgPerWeek: 1.5 });

    expect(objective.baseKcal + objective.activeKcal).toBe(1500);
  });
});

describe('usualActivity', () => {
  const fortnight = (kcal: (index: number) => number) =>
    Array.from({ length: 14 }, (_, index) => ({
      date: addDays('2026-09-19', index),
      activeKcal: kcal(index),
    }));

  it('averages the fortnight before the day, leaving the day itself out', () => {
    const usual = usualActivity([...fortnight(() => 400), { date: '2026-10-03', activeKcal: 2000 }], '2026-10-03');

    expect(usual.usualKcal).toBe(400);
    expect(usual.days).toHaveLength(14);
    expect(usual.days[13]?.date).toBe('2026-10-02');
  });

  it('leaves out the days the watch spent off the wrist', () => {
    const usual = usualActivity(fortnight((index) => (index % 2 === 0 ? 500 : 20)), '2026-10-03');

    expect(usual.usualKcal).toBe(500);
    expect(Arr.filter(usual.days, (day) => !day.worn)).toHaveLength(7);
  });

  it('knows no usual day under a week of watch', () => {
    expect(usualActivity(fortnight((index) => (index < 6 ? 450 : 0)), '2026-10-03').usualKcal).toBeNull();
  });
});
