import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Str from 'effect/String';
import {
  averageOfLogged,
  hungerFactor,
  isCompleteDay,
  milestones,
  project,
  projectRange,
  recapStrength,
  recapSuggestion,
  smoothWeights,
  weightTrend,
  type DayPoint,
  type WeekFacts,
} from './progress';

const day = (date: string, consumedKcal: number, logged = true): DayPoint => ({
  date,
  consumedKcal,
  budgetKcal: 2100,
  proteinG: 0,
  carbG: 0,
  fatG: 0,
  fiberG: 0,
  logged,
  complete: true,
  movedBonusKcal: 0,
});

describe('smoothWeights', () => {
  it('averages over the days available so far', () => {
    const points = smoothWeights([
      { date: '2026-09-01', kg: 76 },
      { date: '2026-09-02', kg: 75 },
      { date: '2026-09-03', kg: 77 },
    ]);

    expect(points[0].smoothedKg).toBe(76);
    expect(points[1].smoothedKg).toBe(75.5);
    expect(points[2].smoothedKg).toBe(76);
  });

  it('keeps the raw reading beside the smoothed one', () => {
    const points = smoothWeights([{ date: '2026-09-01', kg: 76.4 }]);
    expect(points[0].kg).toBe(76.4);
  });

  it('forgets samples older than the window', () => {
    const samples = Array.from({ length: 9 }, (_, index) => ({
      date: `2026-09-0${index + 1}`,
      kg: index < 2 ? 80 : 70,
    }));

    expect(smoothWeights(samples, 7).at(-1)?.smoothedKg).toBe(70);
  });

  it('averages over calendar days, not over readings weeks apart', () => {
    const points = smoothWeights([
      { date: '2026-01-01', kg: 90 },
      { date: '2026-03-01', kg: 85 },
    ]);

    expect(points[1].smoothedKg).toBe(85);
  });

  it('keeps a reading six days back and drops one seven days back', () => {
    const points = smoothWeights([
      { date: '2026-09-01', kg: 80 },
      { date: '2026-09-02', kg: 78 },
      { date: '2026-09-08', kg: 76 },
    ]);

    expect(points[2].smoothedKg).toBe(77);
  });
});

describe('weightTrend', () => {
  const series = (kgs: number[]) =>
    Arr.map(kgs, (kg, index) => ({ date: `2026-09-${Str.padStart(String(index + 1), 2, '0')}`, kg }));

  it('reads a steady loss as kilos per week', () => {
    const trend = weightTrend(series(Array.from({ length: 15 }, (_, index) => 76 - index * 0.06)));

    expect(trend?.ratePerWeekKg).toBeCloseTo(-0.42, 2);
    expect(trend?.kg).toBeCloseTo(75.16, 2);
  });

  it('reports a flat series as no movement', () => {
    expect(weightTrend(series(Array(10).fill(75)))?.ratePerWeekKg).toBe(0);
  });

  it('knows a clean line from a noisy one', () => {
    const clean = weightTrend(series(Array.from({ length: 15 }, (_, index) => 76 - index * 0.06)));
    const noisy = weightTrend(
      series(Array.from({ length: 15 }, (_, index) => 76 - index * 0.06 + (index % 2 === 0 ? 0.5 : -0.5))),
    );

    expect(clean?.rateErrorKg).toBe(0);
    expect(noisy?.rateErrorKg).toBeGreaterThan(0.1);
  });

  it('refuses to call a trend on two readings', () => {
    expect(weightTrend(series([76, 75.8]))).toBeNull();
  });

  it('refuses to call a trend on readings less than a week apart', () => {
    expect(weightTrend(series([76, 75, 74]))).toBeNull();
    expect(weightTrend(series([76, 75.9, 75.8, 75.7, 75.6, 75.5, 75.4]))).toBeNull();
    expect(weightTrend(series([76, 75.9, 75.8, 75.7, 75.6, 75.5, 75.4, 75.3]))).not.toBeNull();
  });

  it('is not turned around by a heavy first reading', () => {
    // Averaged first, these read as a gain of 0.14 kg a week.
    const trend = weightTrend([
      { date: '2026-09-09', kg: 72 },
      { date: '2026-09-10', kg: 73 },
      { date: '2026-09-16', kg: 72.6 },
      { date: '2026-09-18', kg: 71.5 },
    ]);

    expect(trend?.ratePerWeekKg).toBe(-0.47);
  });
});

describe('project', () => {
  const from = DateTime.toDateUtc(DateTime.makeUnsafe('2026-09-10T00:00:00.000Z'));

  it('dates the moment the target is reached', () => {
    expect(project(74.2, -0.43, 72, 'light', from)?.onDate).toBe('2026-10-17');
  });

  it('slows down on the way to a far target', () => {
    // 20 kg at half a kilo a week: 280 days on a straight line.
    expect(project(90, -0.5, 70, 'light', from)?.onDate).toBe('2027-10-03');
  });

  it('slows down more for a body that moves more, each kilo costing it more a day', () => {
    const light = project(90, -0.5, 70, 'light', from)!.onDate;
    const active = project(90, -0.5, 70, 'active', from)!.onDate;
    expect(active > light).toBe(true);
  });

  it('gives up when the trend heads away from the target', () => {
    expect(project(74.2, 0.4, 72, 'light', from)).toBeNull();
  });

  it('gives up on a flat trend', () => {
    expect(project(74.2, 0, 72, 'light', from)).toBeNull();
  });

  it('gives up on a target past where the trend levels off', () => {
    expect(project(120, -0.05, 70, 'light', from)).toBeNull();
  });
});

describe('isCompleteDay', () => {
  const light = { consumedKcal: 600, budgetKcal: 1500, skipped: [] };

  it('takes a day eaten to half its objective as written through', () => {
    expect(isCompleteDay({ ...light, consumedKcal: 800, covered: ['lunch'] })).toBe(true);
  });

  it('takes a light day as half written while a usual meal is missing', () => {
    expect(isCompleteDay({ ...light, covered: ['breakfast', 'lunch'] })).toBe(false);
  });

  it('takes a light day as whole once the missing meal is said to be skipped', () => {
    expect(isCompleteDay({ ...light, covered: ['breakfast', 'lunch', 'dinner'] })).toBe(true);
  });

  it('does not wait for a meal the person usually goes without', () => {
    expect(isCompleteDay({ ...light, covered: ['lunch', 'dinner'], skipped: ['breakfast'] })).toBe(true);
  });

  it('does not take a day as whole against an objective of nothing', () => {
    expect(isCompleteDay({ ...light, consumedKcal: 0, budgetKcal: 0, covered: [] })).toBe(false);
    expect(isCompleteDay({ ...light, consumedKcal: 300, budgetKcal: 0, covered: ['lunch'] })).toBe(false);
  });
});

describe('averageOfLogged', () => {
  it('ignores the days with nothing logged', () => {
    expect(averageOfLogged([day('2026-09-01', 2000), day('2026-09-02', 0, false)])).toBe(2000);
  });

  it('leaves out a day written down only in part', () => {
    expect(
      averageOfLogged([day('2026-09-01', 1800), { ...day('2026-09-02', 450), complete: false }]),
    ).toBe(1800);
  });

  it('returns zero when the week is empty rather than dividing by nothing', () => {
    expect(averageOfLogged([day('2026-09-01', 0, false)])).toBe(0);
  });
});

describe('projectRange', () => {
  const from = DateTime.toDateUtc(DateTime.makeUnsafe('2026-09-10T00:00:00.000Z'));
  const base = { kg: 74.2, targetKg: 72, activityLevel: 'light' as const, from };

  it('brackets the central date with the trend uncertainty', () => {
    const range = projectRange({ ...base, ratePerWeekKg: -0.43, rateErrorKg: 0.1 });

    expect(range?.onDate).toBe(project(74.2, -0.43, 72, 'light', from)?.onDate);
    expect(range!.earliest < range!.onDate).toBe(true);
    expect(range!.latest! > range!.onDate).toBe(true);
  });

  it('collapses to one date on a line without noise', () => {
    const range = projectRange({ ...base, ratePerWeekKg: -0.43, rateErrorKg: 0 });
    expect(range?.earliest).toBe(range?.onDate);
    expect(range?.latest).toBe(range?.onDate);
  });

  it('leaves the latest open when the slow side never arrives', () => {
    const range = projectRange({ ...base, ratePerWeekKg: -0.2, rateErrorKg: 0.3 });
    expect(range?.latest).toBeNull();
  });

  it('gives nothing when the trend itself never arrives', () => {
    expect(projectRange({ ...base, ratePerWeekKg: 0.2, rateErrorKg: 0.1 })).toBeNull();
  });
});

describe('milestones', () => {
  const points = [
    { date: '2026-08-01', kg: 78, smoothedKg: 78 },
    { date: '2026-08-20', kg: 75.6, smoothedKg: 75.9 },
    { date: '2026-09-03', kg: 73.5, smoothedKg: 74 },
    { date: '2026-09-20', kg: 72.1, smoothedKg: 72.6 },
  ];

  it('steps every two kilos between start and target, dated by the trend', () => {
    expect(milestones(points, 78, 68)).toEqual([
      { kg: 76, reachedOn: '2026-08-20' },
      { kg: 74, reachedOn: '2026-09-03' },
      { kg: 72, reachedOn: null },
      { kg: 70, reachedOn: null },
    ]);
  });

  it('ignores a raw reading under a step the trend has not reached', () => {
    const dip = [{ date: '2026-09-01', kg: 75.8, smoothedKg: 76.4 }];
    expect(milestones(dip, 77.4, 72)[0]).toEqual({ kg: 76, reachedOn: null });
  });

  it('climbs for a gain', () => {
    expect(Arr.map(milestones([{ date: '2026-09-01', kg: 62.4, smoothedKg: 62.1 }], 60.5, 66), (step) => step.kg)).toEqual([
      62, 64,
    ]);
  });
});

describe('hungerFactor', () => {
  const evening = (hungry: boolean, snack: boolean, protein = false) => ({ hungry, snack, protein });

  it('names the snack when the hungry evenings are the days without one', () => {
    const evenings = [
      evening(true, false), evening(true, false), evening(false, false),
      evening(false, true), evening(false, true), evening(false, true),
    ];
    expect(hungerFactor(evenings)).toBe('snack');
  });

  it('says nothing under three evenings on a side', () => {
    expect(hungerFactor([evening(true, false), evening(true, false), evening(false, true)])).toBeNull();
  });

  it('says nothing when both sides are as hungry', () => {
    const evenings = [
      evening(true, false), evening(false, false), evening(true, false),
      evening(true, true), evening(false, true), evening(true, true),
    ];
    expect(hungerFactor(evenings)).toBeNull();
  });
});

describe('the Monday recap', () => {
  const week: WeekFacts = {
    goal: 'lose',
    completeDays: 5,
    loggedDays: 5,
    averageKcal: 1900,
    budgetKcal: 1800,
    proteinG: 90,
    previousProteinG: [100, null, 95],
    trendDeltaKg: -0.2,
    previousTrendDeltaKg: -0.4,
    hungryEvenings: 0,
    hungerFactor: null,
  };

  it('praises the best protein of the month first', () => {
    expect(recapStrength({ ...week, proteinG: 110, loggedDays: 7 })).toBe('protein_best');
  });

  it('then a week logged whole, then a week on budget, then a better trend', () => {
    expect(recapStrength({ ...week, loggedDays: 7 })).toBe('all_logged');
    expect(recapStrength({ ...week, averageKcal: 1750 })).toBe('on_target');
    expect(recapStrength({ ...week, trendDeltaKg: -0.5 })).toBe('better_trend');
  });

  it('sees no better trend in a weight being kept', () => {
    expect(recapStrength({ ...week, goal: 'maintain', trendDeltaKg: -0.5 })).toBeNull();
    expect(recapStrength({ ...week, goal: 'maintain', trendDeltaKg: 0.1, previousTrendDeltaKg: -0.4 })).toBeNull();
  });

  it('praises nothing rather than something made up', () => {
    expect(recapStrength(week)).toBeNull();
  });

  it('reads a gain the other way round', () => {
    expect(recapStrength({ ...week, goal: 'gain', averageKcal: 1900, budgetKcal: 2000, trendDeltaKg: -0.5 })).toBeNull();
    expect(recapStrength({ ...week, goal: 'gain', averageKcal: 2100, budgetKcal: 2000 })).toBe('on_target');
  });

  it('puts hunger before gaps before portions', () => {
    const everything = { ...week, hungryEvenings: 3, loggedDays: 4, averageKcal: 2100 };
    expect(recapSuggestion({ ...everything, hungerFactor: 'snack' })).toBe('hunger_snack');
    expect(recapSuggestion({ ...everything, hungryEvenings: 0 })).toBe('gaps');
    expect(recapSuggestion({ ...everything, hungryEvenings: 0, loggedDays: 6 })).toBe('over_budget');
  });

  it('suggests nothing on a week that needs nothing', () => {
    expect(recapSuggestion(week)).toBeNull();
  });
});
