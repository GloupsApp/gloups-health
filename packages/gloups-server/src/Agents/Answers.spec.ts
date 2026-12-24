import { describe, expect, it } from 'bun:test';
import { AGENT_SCOPES, type AgentScope } from '@gloups/contracts';
import { unknownBody } from '@gloups/domain/Body/Body.state';
import { emptyDay } from '@gloups/domain/Day/Day.state';
import { rescaledLine } from '@gloups/domain/Day/figures';
import { newMeal } from '@gloups/domain/Day/Meal';
import { PersonId } from '@gloups/domain/Person.id';
import { daySummary } from '@gloups/domain/rules/day';
import { declared, eatenShares } from '@gloups/domain/rules/meal';
import { planOf } from '@gloups/domain/rules/planned';
import { Array as Arr, Effect, Schema } from 'effect';
import { dayAnswer } from './Answers.ts';
import { AgentDay } from './Shapes.ts';

const person = PersonId.make('synthetic-person');
const DATE = '2026-11-09';
const eatenAt = Date.UTC(2026, 10, 9, 12, 30);

const rice = declared({
  name: 'Rice',
  hidden: false,
  portion: { quantity: 1, unit: 'bowl', grams: 180, kcal: 230, proteinG: 5, carbG: 50, fatG: 1, fiberG: 1, alcoholG: 0 },
});
const meal = newMeal({
  id: 'm-1',
  eatenAt,
  mealType: 'lunch',
  source: 'photo',
  title: 'Rice',
  model: 'synthetic-model',
  spread: 0.1,
  scale: 'a plate of 27 cm',
  photos: [`${person}/m-1/0.jpg`, `${person}/1757000000000-ab12.jpg`],
  foods: [rice],
});
/** Weighed in kilos, and most of it left: the share rounds to nothing, which the answer has no room for. */
const pinch = newMeal({
  ...meal,
  id: 'm-2',
  eatenAt: eatenAt + 60_000,
  foods: [declared({ ...rice, portion: { ...rice.portion, quantity: 0.1, unit: 'kg' } })],
});
const left = { scaleFactor: 1, eatenShare: eatenShares.mostLeft };
const plans = [
  { mealType: 'dinner', ...planOf({ title: 'Soup', totalKcal: 400, ingredients: [{ name: 'Leek', quantity: null, alternative: null }] }) },
  { mealType: 'lunch', ...planOf({ title: 'Rice', totalKcal: 230, doneMealId: 'm-1' }) },
] as const;
const day = {
  ...emptyDay,
  meals: [meal, { ...pinch, ...left, items: Arr.map(pinch.items, rescaledLine(left)) }],
  plans,
};
const summary = daySummary({ date: DATE, day, body: unknownBody, now: eatenAt });
/** As it leaves for the agent. */
const answered = (check: (answer: typeof AgentDay.Encoded) => void) => () =>
  Schema.encodeEffect(AgentDay)(dayAnswer({ date: DATE, person, scopes: AGENT_SCOPES, summary })).pipe(
    Effect.map(check),
    Effect.runPromise,
  );

describe('a day an agent reads', () => {
  it('names each photo without saying whose it is', answered((answer) => {
    const takenAt = '2026-11-09T12:30:00.000Z';
    expect(answer.meals).toMatchObject([
      {
        id: 'm-1',
        status: 'analyzed',
        hasPhoto: true,
        photos: [
          { id: 'm-1/0.jpg', takenAt },
          { id: '1757000000000-ab12.jpg', takenAt },
        ],
        model: 'synthetic-model',
        kcalLow: 207,
        kcalHigh: 253,
      },
      { id: 'm-2' },
    ]);
    expect(Bun.inspect(answer)).not.toContain(person);
  }));

  it('says some of a food was eaten when its share rounds to nothing', answered((answer) => {
    expect(answer.meals?.[1]).toMatchObject({ eatenShare: 0.25, items: [{ quantity: 0.1, unit: 'kg', kcal: 58 }] });
  }));

  it('names what is planned by its day and its moment', answered((answer) => {
    expect(answer.planned).toMatchObject([
      { id: '2026-11-09.dinner', date: DATE, mealType: 'dinner', title: 'Soup', ingredients: [{ name: 'Leek' }] },
    ]);
  }));

  it('keeps nothing of how the journal counts', answered((answer) => {
    expect(answer.meals?.[0]).not.toHaveProperty('nextLine');
    expect(answer.meals?.[0]?.items[0]).not.toHaveProperty('unscaled');
  }));
});

describe('a day read with fewer permissions', () => {
  const profile = {
    sex: 'female', birthYear: 1990, heightCm: 170, weightKg: 70, activityLevel: 'light', goal: 'lose', rateKgPerWeek: 0.5,
    targetWeightKg: 65, timeZone: 'Europe/Paris', expecting: false, skippedMoments: [],
  } as const;
  const review = {
    at: eatenAt - 60_000, deltaKcal: 0, budgetKcal: 1800, observedKgPerWeek: -0.2, askedKgPerWeek: -0.5, daysLogged: 14,
    weighIns: 5, hungryDays: 3, verdict: 'strained', acknowledged: false, undoneAt: null,
  } as const;
  // Everything the journal can know of a day, on a day when the watch raised the target.
  const full = daySummary({
    date: DATE,
    day: { ...day, hunger: 'hungry', fasted: ['breakfast'] },
    body: {
      ...unknownBody,
      profile,
      adjustKcal: -100,
      reviews: [review],
      activity: Arr.makeBy(9, (index) => ({ date: `2026-11-0${index + 1}`, activeKcal: index === 8 ? 1500 : 300, steps: 5000 })),
    },
    now: eatenAt,
  });
  const read = (...scopes: readonly AgentScope[]) => dayAnswer({ date: DATE, person, scopes, summary: full });

  it('holds the meals, the totals and the targets, and nothing else', () => {
    expect(full).toMatchObject({ steps: 5000, hunger: 'hungry', plannedKcal: 400 });
    expect(full.activeKcal).toBeGreaterThan(0);

    const { meals, ...answer } = read('meals:read');
    expect(meals).toHaveLength(2);
    expect(answer).toEqual({
      budgetKcal: full.budgetKcal,
      consumedKcal: full.consumedKcal,
      remainingKcal: full.remainingKcal,
      protein: full.protein,
      carb: full.carb,
      fat: full.fat,
      fiber: full.fiber,
      alcoholG: 0,
      pendingCount: 0,
      // The target is given, and not what the body or the watch had to do with it.
      baseBudgetKcal: full.budgetKcal,
      activeKcal: 0,
      activeDoneKcal: 0,
      restingKcal: 0,
      movingKcal: 0,
      usualMovingKcal: 0,
      usualSource: 'profile',
      untilRaiseKcal: 0,
      recentActivity: [],
      deltaKcal: 0,
      adjustKcal: 0,
      adjustment: null,
      objectiveSource: 'estimated',
      steps: 0,
      hunger: null,
      asksHunger: false,
      fasted: [],
      planned: [],
      plannedKcal: 0,
    });
  });

  it('holds the plans of whoever allowed them', () => {
    expect(read('meals:read', 'plan:read')).toEqual({
      ...read('meals:read'),
      planned: [expect.objectContaining({ title: 'Soup' })],
      plannedKcal: 400,
    });
  });

  it('holds how the weight moves of whoever allowed it, and not how hungry they were', () => {
    const { acknowledged: _seen, at: _at, undoneAt: _undone, ...verdict } = review;
    expect(read('meals:read', 'body:read')).toEqual({
      ...read('meals:read'),
      adjustment: { ...verdict, hungryDays: 0, verdict: 'held' },
    });
  });
});
