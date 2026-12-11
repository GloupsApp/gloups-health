import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import { summariseDay } from './day';
import type { Meal, MealStatus } from './meal';

const meal = (
  kcal: number,
  protein: number,
  carb: number,
  fat: number,
  fiber: number,
  status: MealStatus = 'analyzed',
): Meal => ({
  id: `m-${kcal}-${status}`,
  model: null,
  scale: null,
  scaleFactor: 1,
  eatenShare: 1,
  eatenAt: DateTime.toDateUtc(DateTime.makeUnsafe('2026-09-09T12:00:00Z')),
  mealType: 'lunch',
  source: 'photo',
  status,
  hasPhoto: false,
  photos: [],
  title: 'Repas',
  totalKcal: kcal,
  kcalLow: kcal - 40,
  kcalHigh: kcal + 40,
  proteinG: protein,
  carbG: carb,
  fatG: fat,
  fiberG: fiber,
  alcoholG: 0,
  items: [],
});

const plan = (kcal: number, doneMealId: string | null = null) => ({
  id: `p${kcal}`,
  date: '2026-09-12',
  mealType: 'dinner' as const,
  title: 'Cabillaud, riz, haricots',
  totalKcal: kcal,
  proteinG: 38,
  carbG: 52,
  fatG: 11,
  fiberG: 9,
  minutes: 25,
  ingredients: [],
  description: null,
  steps: [],
  doneMealId,
  batchId: null,
  note: null,
});

describe('summariseDay', () => {
  it('carries what is still planned, and drops a plan already eaten', () => {
    const summary = summariseDay({
      baseBudgetKcal: 1500,
      activeKcal: 0,
      activeDoneKcal: 0,
      usualMovingKcal: 0,
      usualSource: 'profile' as const,
      recentActivity: [],
      untilRaiseKcal: 0,
      restingKcal: 1500,
      movingKcal: 0,
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      hunger: null,
      asksHunger: false,
      steps: 0,
      objectiveSource: 'estimated' as const,
      targets: { proteinG: 130, carbG: 230, fatG: 70, fiberG: 30 },
      planned: [plan(512), plan(480, 'meal_1')],
      fasted: [],
      meals: [meal(480, 20, 40, 12, 4)],
    });
    expect(summary.plannedKcal).toBe(512);
    expect(summary.planned).toHaveLength(1);
    expect(summary.remainingKcal).toBe(1020);
  });

  it('adds the active calories to the base budget', () => {
    const summary = summariseDay({
      baseBudgetKcal: 2100,
      activeKcal: 320,
      activeDoneKcal: 320,
      usualMovingKcal: 0,
      usualSource: 'profile' as const,
      recentActivity: [],
      untilRaiseKcal: 0,
      restingKcal: 2100,
      movingKcal: 320,
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      hunger: null,
      asksHunger: false,
      steps: 8000,
      objectiveSource: 'estimated' as const,
      targets: { proteinG: 130, carbG: 230, fatG: 70, fiberG: 30 },
      planned: [],
      fasted: [],
      meals: [meal(420, 12, 60, 14, 5), meal(640, 38, 52, 24, 4), meal(90, 4, 8, 4, 0)],
    });
    expect(summary.budgetKcal).toBe(2420);
    expect(summary.consumedKcal).toBe(1150);
    expect(summary.remainingKcal).toBe(1270);
    expect(summary.activeKcal).toBe(320);
  });

  it('ignores meals that are still pending', () => {
    const summary = summariseDay({
      baseBudgetKcal: 2100,
      activeKcal: 0,
      activeDoneKcal: 0,
      usualMovingKcal: 0,
      usualSource: 'profile' as const,
      recentActivity: [],
      untilRaiseKcal: 0,
      restingKcal: 2100,
      movingKcal: 0,
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      hunger: null,
      asksHunger: false,
      steps: 0,
      objectiveSource: 'estimated' as const,
      targets: { proteinG: 130, carbG: 230, fatG: 70, fiberG: 30 },
      planned: [],
      fasted: [],
      meals: [meal(420, 12, 60, 14, 5), meal(500, 20, 40, 18, 0, 'pending')],
    });
    expect(summary.consumedKcal).toBe(420);
    expect(summary.pendingCount).toBe(1);
  });

  it('reports a negative remainder rather than clamping to zero', () => {
    const summary = summariseDay({
      baseBudgetKcal: 1800,
      activeKcal: 0,
      activeDoneKcal: 0,
      usualMovingKcal: 0,
      usualSource: 'profile' as const,
      recentActivity: [],
      untilRaiseKcal: 0,
      restingKcal: 2100,
      movingKcal: 0,
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      hunger: null,
      asksHunger: false,
      steps: 0,
      objectiveSource: 'estimated' as const,
      targets: { proteinG: 130, carbG: 230, fatG: 70, fiberG: 30 },
      planned: [],
      fasted: [],
      meals: [meal(2000, 80, 200, 70, 16)],
    });
    expect(summary.remainingKcal).toBe(-200);
  });

  it('counts fibre alongside the three macros', () => {
    const summary = summariseDay({
      baseBudgetKcal: 2100,
      activeKcal: 0,
      activeDoneKcal: 0,
      usualMovingKcal: 0,
      usualSource: 'profile' as const,
      recentActivity: [],
      untilRaiseKcal: 0,
      restingKcal: 2100,
      movingKcal: 0,
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      hunger: null,
      asksHunger: false,
      steps: 0,
      objectiveSource: 'estimated' as const,
      targets: { proteinG: 130, carbG: 230, fatG: 70, fiberG: 30 },
      planned: [],
      fasted: [],
      meals: [meal(420, 12, 60, 14, 5), meal(640, 38, 52, 24, 4)],
    });
    expect(summary.fiber).toEqual({ consumedG: 9, targetG: 30 });
  });
});

describe('summariseDay rounding', () => {
  it('adds grams up to the tenth, without float dust', () => {
    const summary = summariseDay({
      baseBudgetKcal: 2100,
      activeKcal: 0,
      activeDoneKcal: 0,
      usualMovingKcal: 0,
      usualSource: 'profile' as const,
      recentActivity: [],
      untilRaiseKcal: 0,
      restingKcal: 2100,
      movingKcal: 0,
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      hunger: null,
      asksHunger: false,
      steps: 0,
      objectiveSource: 'estimated' as const,
      targets: { proteinG: 130, carbG: 230, fatG: 70, fiberG: 30 },
      planned: [],
      fasted: [],
      meals: [meal(100, 0.1, 0.1, 0.1, 0.1), meal(200, 0.2, 0.2, 0.2, 0.2)],
    });
    expect(Arr.map([summary.protein, summary.carb, summary.fat, summary.fiber], (macro) => macro.consumedG)).toEqual([
      0.3, 0.3, 0.3, 0.3,
    ]);
  });
});
