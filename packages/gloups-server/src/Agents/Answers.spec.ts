import { describe, expect, it } from 'bun:test';
import { daySummarySchema } from '@gloups/contracts';
import { unknownBody } from '@gloups/domain/Body/Body.state';
import { emptyDay } from '@gloups/domain/Day/Day.state';
import { newMeal } from '@gloups/domain/Day/Meal';
import { PersonId } from '@gloups/domain/Person.id';
import { daySummary } from '@gloups/domain/rules/day';
import { declared } from '@gloups/domain/rules/meal';
import { planOf } from '@gloups/domain/rules/planned';
import { Effect, Schema } from 'effect';
import { dayAnswer } from './Answers.ts';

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
const summary = daySummary({
  date: DATE,
  day: {
    ...emptyDay,
    meals: [meal],
    plans: [
      { mealType: 'dinner', ...planOf({ title: 'Soup', totalKcal: 400, ingredients: [{ name: 'Leek', quantity: null, alternative: null }] }) },
      { mealType: 'lunch', ...planOf({ title: 'Rice', totalKcal: 230, doneMealId: 'm-1' }) },
    ],
  },
  body: unknownBody,
  now: eatenAt,
});
/** As it leaves for the agent. */
const answered = (check: (answer: typeof daySummarySchema.Encoded) => void) => () =>
  Schema.encodeEffect(daySummarySchema)(dayAnswer({ date: DATE, person, summary })).pipe(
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
    ]);
    expect(Bun.inspect(answer)).not.toContain(person);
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
