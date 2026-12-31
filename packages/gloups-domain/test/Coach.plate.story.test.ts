import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';

import { Account } from '../src/Account/Account.aggregate.ts';
import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import type { CoachPlate } from '../src/Ai/CoachVoice.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet } from '../src/Coach/CoachTurnSheet.view.ts';
import { Conversation } from '../src/Coach/Conversation.view.ts';
import { NotePlate, PlateNoted } from '../src/Coach/NotePlate.command.ts';
import { PlateNotFound } from '../src/Coach/PlateNotFound.rejection.ts';
import { AskEstimate, EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { type DayId, dayOf } from '../src/Day/Day.id.ts';
import { EstimateFailed, FailEstimate } from '../src/Day/FailEstimate.command.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { RecordEstimate } from '../src/Day/RecordEstimate.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { ReadingRestarted, RestartReading } from '../src/Day/RestartReading.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { asked, began, coach, one, said } from './Coach.fixtures.ts';
import { alex, asAlex, asSam, noon, rice, sam } from './Day.fixtures.ts';

const turn = CoachTurn.ref(one);
const account = Account.ref(sam);
const today = Day.ref(dayOf(sam, '2026-12-21'));
const tomorrow = Day.ref(dayOf(sam, '2026-12-22'));
const mealId = 'coach_one_plate';
const plate: CoachPlate = {
  title: 'Ton dîner',
  items: [
    { name: 'patate douce rôtie', quantity: '250 g' },
    { name: 'feta', quantity: '30 g' },
  ],
  totalKcal: 520,
  proteinG: 40,
};

/** Notes it, as a phone does that shows the plate noted for this day, or for none. */
const note = (day = today.id, shown: DayId | null = null) =>
  Story.when(NotePlate.make({ turn: one, day, shown, eatenAt: noon, language: 'fr' }));
const aim = {
  _tag: 'NewMeal',
  evidence: { _tag: 'Words', text: '250 g de patate douce rôtie, 30 g de feta', spoken: false },
} as const;
/** The plate on its way to a day, the first time or a later one. */
const noted = (time = 0, day = today) => {
  const readingId = `coach_one_plate_${time}`;
  return [
    Story.then(turn, PlateNoted.make({ mealId, day: day.id })),
    Story.then(day, EstimateAsked.make({ readingId, mealId, aim, eatenAt: noon, language: 'fr' })),
    Story.then(account, AnalysisReserved.make({ runId: `${day.id}/${readingId}`, on: '2026-12-21' })),
  ];
};
/** What the reader does with it. */
const read = (readingId = 'coach_one_plate_0', day = today) => {
  const answer = { title: 'Patate et feta', mealType: 'dinner', eatenAt: noon, spread: 0.1, scale: null, model: 'm' } as const;
  const { title, ...rest } = answer;
  return [
    Story.when(RestartReading.make({ day: day.id, readingId, attempt: 1 })),
    Story.then(day, ReadingRestarted.make({ readingId, attempt: 1 })),
    Story.when(RecordEstimate.make({ day: day.id, readingId, attempt: 1, ...answer, items: [rice], corrects: null })),
    Story.then(
      day,
      MealLogged.make({ meal: newMeal({ ...rest, title, id: mealId, source: 'text', photos: [], foods: [rice] }) }),
    ),
  ];
};
const start = [Story.clock(noon), asSam, Story.given(turn, asked(), began(), said({ text: 'Voilà.', plate }))] as const;
const shows = (expected: object) =>
  Story.view(Conversation, sam, ({ turns: [last] }) => expect(last).toMatchObject(expected));
const dinner = { id: mealId, title: 'Patate et feta', totalKcal: 180, action: 'logged' };

describe('NotePlate', () => {
  it.effect('has the plate read like a meal told in words, and the thread shows the meal it became', () =>
    coach()(
      ...start,
      Story.view(CoachTurnSheet, turn, { plate }),
      shows({ plate: { ...plate, mealId: null, day: null }, meals: [] }),
      note(),
      ...noted(),
      shows({ plate: { mealId, day: today.id }, meals: [] }),
      // A second tap, while it is read and once it is there.
      note(),
      Story.then(today),
      ...read(),
      shows({ plate: { mealId }, meals: [{ ...dinner, undone: false }] }),
      note(),
      Story.then(today),
    ),
  );

  it.effect('is on one day only, whatever day a phone that missed it asks for', () =>
    coach()(
      ...start,
      note(),
      ...noted(),
      // Midnight has passed: while it is read, and once it is there.
      note(tomorrow.id),
      Story.then(tomorrow),
      ...read(),
      note(tomorrow.id),
      note(tomorrow.id, today.id),
      Story.then(tomorrow),
      Story.then(turn),
      Story.then(account),
      // Removed, it can be noted elsewhere, by a phone that knows of it.
      Story.when(RemoveMeal.make({ day: today.id, mealId })),
      Story.then(today, MealRemoved.make({ mealId, photos: [], unread: [] })),
      note(tomorrow.id),
      Story.then(tomorrow),
      note(tomorrow.id, today.id),
      ...noted(1, tomorrow),
    ),
  );

  it.effect('can be noted again once its meal was removed, on that day or another', () =>
    coach()(
      ...start,
      note(),
      ...noted(),
      ...read(),
      Story.when(RemoveMeal.make({ day: today.id, mealId })),
      Story.then(today, MealRemoved.make({ mealId, photos: [], unread: [] })),
      shows({ plate: { mealId: null }, meals: [{ undone: true }] }),
      note(tomorrow.id, today.id),
      ...noted(1, tomorrow),
      ...read('coach_one_plate_1', tomorrow),
      shows({ plate: { mealId }, meals: [{ ...dinner, undone: false }] }),
    ),
  );

  it.effect('can be noted again when it could not be read, from the thread or from the day', () => {
    const fails = (readingId: string) => [
      Story.when(RestartReading.make({ day: today.id, readingId, attempt: 1 })),
      Story.then(today, ReadingRestarted.make({ readingId, attempt: 1 })),
      Story.when(FailEstimate.make({ day: today.id, readingId, attempt: 1, reason: 'unavailable' })),
      Story.then(today, EstimateFailed.make({ readingId, reason: 'unavailable' })),
      shows({ plate: { mealId: null }, meals: [] }),
    ];
    const estimate = { readingId: 'r-1', mealId, aim, eatenAt: noon, language: 'fr' } as const;
    return coach()(
      ...start,
      note(),
      ...noted(),
      ...fails('coach_one_plate_0'),
      note(),
      ...noted(1),
      shows({ plate: { mealId } }),
      ...fails('coach_one_plate_1'),
      Story.when(AskEstimate.make({ day: today.id, ...estimate })),
      Story.then(today, EstimateAsked.make(estimate)),
      Story.then(account, AnalysisReserved.make({ runId: `${today.id}/r-1`, on: '2026-12-21' })),
      ...read('r-1'),
      shows({ plate: { mealId }, meals: [{ ...dinner, undone: false }] }),
    );
  });

  it.effect('finds no plate on an answer without one, or on a turn still open', () =>
    coach()(
      Story.clock(noon),
      asSam,
      note(),
      Story.rejected(PlateNotFound.make()),
      Story.given(turn, asked(), began()),
      note(),
      Story.rejected(PlateNotFound.make()),
      Story.given(turn, said({ text: 'Voilà.' })),
      note(),
      Story.rejected(PlateNotFound.make()),
    ),
  );

  it.effect('costs an analysis, and is refused when none is left', () =>
    coach()(
      ...start,
      Story.given(
        account,
        AnalysisReserved.make({ runId: 'a', on: '2026-12-21' }),
        AnalysisReserved.make({ runId: 'b', on: '2026-12-21' }),
        AnalysisReserved.make({ runId: 'c', on: '2026-12-21' }),
      ),
      note(),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 11, 22) })),
    ),
  );

  it.effect('is nobody else’s to note, nor to put on someone else’s day', () =>
    coach()(
      ...start,
      note(dayOf(alex, '2026-12-21')),
      Story.rejected(NotYours.make()),
      note(today.id, dayOf(alex, '2026-12-21')),
      Story.rejected(NotYours.make()),
      asAlex,
      note(),
      Story.rejected(NotYours.make()),
      note(dayOf(alex, '2026-12-21')),
      Story.rejected(NotYours.make()),
    ),
  );
});
