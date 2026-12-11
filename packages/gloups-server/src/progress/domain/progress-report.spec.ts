import { describe, expect, it } from 'bun:test';
import { Array as Arr } from 'effect';
import { dateAt } from '../../shared/domain/wall-clock';
import { progressDays, progressReport, type ProgressProfile, type ProgressSnapshot } from './progress-report';

const DAY = 86_400_000;
const now = dateAt(Date.UTC(2026, 8, 16, 12));
const dayAt = (back: number) => dateAt(Date.UTC(2026, 8, 16) - back * DAY);

const profile: ProgressProfile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 70,
  timeZone: 'Europe/Paris',
  skippedMoments: null,
  user: { budgetAdjustKcal: 0, reviewAfter: null, createdAt: dayAt(120) },
};

const empty: ProgressSnapshot = {
  profile,
  meals: [],
  activity: [],
  weights: [],
  evenings: [],
  adjustments: [],
  fasts: [],
  portionFixes: [],
};

/** A reading a day for four weeks, moving at this pace. */
const weighIns = (kgPerWeek: number, start = 75) =>
  Array.from({ length: 28 }, (_, index) => ({
    measuredAt: dateAt(dayAt(27 - index).getTime() + 7 * 3_600_000),
    kg: start + (kgPerWeek * index) / 7,
  }));

describe('progressReport', () => {
  it('reads as a maintained weight without a profile', () => {
    const report = progressReport({ ...empty, profile: undefined }, now);

    expect(report.goal).toBe('maintain');
    expect(report.target).toBeNull();
    expect(report.noProjection).toBe('maintain');
    expect(report.balance).toBeNull();
  });

  it('says how many weigh-ins a date still needs', () => {
    const report = progressReport({ ...empty, weights: weighIns(-0.5).slice(-1) }, now);

    expect(report.noProjection).toBe('few_weights');
    expect(report.weighInsMissing).toBeGreaterThan(0);
  });

  it('gives a date when the trend heads for the target', () => {
    const report = progressReport({ ...empty, weights: weighIns(-0.5) }, now);

    expect(report.noProjection).toBeNull();
    expect(report.projection).not.toBeNull();
  });

  it('gives no date when the weight goes the wrong way', () => {
    expect(progressReport({ ...empty, weights: weighIns(0.5) }, now).noProjection).toBe('wrong_way');
  });

  it('gives no date on a plateau', () => {
    expect(progressReport({ ...empty, weights: weighIns(0) }, now).noProjection).toBe('plateau');
  });

  it('says the target is reached once it is passed', () => {
    expect(progressReport({ ...empty, weights: weighIns(-0.5, 68) }, now).noProjection).toBe('reached');
  });

  it('keeps the last reading of a day', () => {
    const morning = dateAt(dayAt(1).getTime() + 7 * 3_600_000);
    const evening = dateAt(dayAt(1).getTime() + 18 * 3_600_000);
    const weights = [
      { measuredAt: morning, kg: 75 },
      { measuredAt: evening, kg: 76 },
    ];

    expect(progressReport({ ...empty, weights }, now).latestKg).toBe(76);
  });

  it('waits for ten corrections before naming a pattern', () => {
    const fixes = (count: number) => Array.from({ length: count }, () => ({ saidQuantity: 1.2, realQuantity: 1 }));

    expect(progressReport({ ...empty, portionFixes: fixes(9) }, now).corrections).toBeNull();
    expect(progressReport({ ...empty, portionFixes: fixes(10) }, now).corrections).toEqual({
      count: 10,
      bias: 0.2,
      spread: 0.2,
    });
  });

  it('leaves out a correction nobody could have meant', () => {
    const fixes = [
      ...Array.from({ length: 9 }, () => ({ saidQuantity: 1.2, realQuantity: 1 })),
      { saidQuantity: 100, realQuantity: 1 },
    ];

    expect(progressReport({ ...empty, portionFixes: fixes }, now).corrections).toBeNull();
  });

  it('has no recap for a week with nothing logged', () => {
    expect(progressReport(empty, now).recap).toBeNull();
  });
});

describe('progressDays', () => {
  it('answers the days asked for, ending today', () => {
    const days = progressDays(empty, 3, now);

    expect(Arr.map(days, ({ date }) => date)).toEqual(['2026-09-14', '2026-09-15', '2026-09-16']);
  });

  it('adds up a day and marks it logged', () => {
    const meal = {
      eatenAt: dateAt(dayAt(0).getTime() + 9 * 3_600_000),
      mealType: 'breakfast',
      totalKcal: 400,
      proteinG: 20.4,
      carbG: 50,
      fatG: 10,
      fiberG: 5,
    };
    const [today] = progressDays({ ...empty, meals: [meal, meal] }, 1, now);

    expect(today).toMatchObject({ consumedKcal: 800, proteinG: 41, logged: true });
  });
});
