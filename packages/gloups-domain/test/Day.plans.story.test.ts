import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';

import { Day } from '../src/Day/Day.aggregate.ts';
import { DayId } from '../src/Day/Day.id.ts';
import { DaySheet } from '../src/Day/DaySheet.view.ts';
import { EatPlanned, PlanEaten, PlanNotFound } from '../src/Day/EatPlanned.command.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { MealMovedAway, MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { FastNoted, NoteFast } from '../src/Day/NoteFast.command.ts';
import { HungerNoted, NoteHunger } from '../src/Day/NoteHunger.command.ts';
import { MealPlanned, PlanMeal } from '../src/Day/PlanMeal.command.ts';
import { RemoveBoxes } from '../src/Day/RemoveBoxes.command.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { PlanRemoved, RemovePlan } from '../src/Day/RemovePlan.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import type { MealType } from '../src/rules/meal.ts';
import { dishOf, foodFromPlan, type Plan, planOf } from '../src/rules/planned.ts';
import { asAlex, asSam, day, monday, noon, story, tuesday } from './Day.fixtures.ts';

const lentils = planOf({
  title: 'Lentils',
  totalKcal: 500,
  proteinG: 30,
  minutes: 30,
  ingredients: [{ name: 'Lentils', quantity: '100 g', alternative: null }],
});
const input = ({ doneMealId: _made, ...plan }: Plan) => plan;
const planned = (mealType: MealType, plan: Partial<Plan> = {}) =>
  MealPlanned.make({ plan: { ...lentils, ...plan, mealType } });
const plan = { day: monday, mealType: 'dinner', plan: input(lentils) } as const;

const eat = { from: monday, to: monday, mealType: 'dinner', dish: dishOf(lentils), mealId: 'm-1', eatenAt: noon } as const;
const eaten = PlanEaten.make({ mealType: 'dinner', mealId: 'm-1' });
const dinner = MealLogged.make({
  meal: newMeal({
    id: 'm-1',
    eatenAt: noon,
    mealType: 'dinner',
    source: 'manual',
    title: 'Lentils',
    model: null,
    spread: 0,
    scale: null,
    photos: [],
    foods: [foodFromPlan(lentils)],
  }),
});

describe('plans', () => {
  it.effect('hold one meal a moment', () =>
    story(
      asSam,
      Story.when(PlanMeal.make(plan)),
      Story.then(day, planned('dinner')),
      Story.when(PlanMeal.make({ ...plan, plan: { ...plan.plan, title: 'Soup' } })),
      Story.then(day, planned('dinner', { title: 'Soup' })),
      Story.when(PlanMeal.make({ ...plan, mealType: 'lunch' })),
      Story.then(day, planned('lunch')),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.plans).toMatchObject([
          { mealType: 'dinner', title: 'Soup' },
          { mealType: 'lunch', title: 'Lentils' },
        ]);
      }),
      Story.when(RemovePlan.make({ day: monday, mealType: 'lunch', dish: dishOf(lentils) })),
      Story.then(day, PlanRemoved.make({ mealType: 'lunch' })),
      Story.when(RemovePlan.make({ day: monday, mealType: 'lunch', dish: dishOf(lentils) })),
      Story.then(day),
    ),
  );

  it.effect('are taken off by the dish on the screen: another put there since stays', () =>
    story(
      asSam,
      Story.given(day, planned('dinner', { title: 'Pizza' })),
      Story.when(RemovePlan.make({ day: monday, mealType: 'dinner', dish: dishOf(lentils) })),
      Story.then(day),
      Story.given(day, planned('dinner', { batchId: 'b-1' })),
      Story.when(RemovePlan.make({ day: monday, mealType: 'dinner', dish: dishOf(lentils) })),
      Story.then(day),
    ),
  );

  it.effect('lose the uneaten boxes of a session called off, and no other', () =>
    story(
      Story.given(
        day,
        planned('breakfast', { batchId: 'b-2' }),
        planned('lunch', { batchId: 'b-1' }),
        planned('dinner', { batchId: 'b-1' }),
        planned('snack'),
        eaten,
      ),
      Story.when(RemoveBoxes.make({ day: monday, batchId: 'b-1' })),
      Story.then(day, PlanRemoved.make({ mealType: 'lunch' })),
      Story.when(RemoveBoxes.make({ day: monday, batchId: 'b-1' })),
      Story.then(day),
    ),
  );
});

describe('EatPlanned', () => {
  it.effect('makes one meal of a plan, however often it is said', () =>
    story(
      asSam,
      Story.given(day, planned('dinner')),
      Story.when(EatPlanned.make(eat)),
      Story.then(day, eaten, dinner),
      Story.when(EatPlanned.make({ ...eat, mealId: 'm-2' })),
      Story.then(day),
      Story.view(DaySheet, day, (sheet) => {
        expect(sheet.plans).toMatchObject([{ doneMealId: 'm-1' }]);
        expect(sheet.meals).toMatchObject([{ id: 'm-1', title: 'Lentils', items: [{ portion: { kcal: 500 } }] }]);
      }),
    ),
  );

  it.effect('logs the meal on the day it was eaten', () =>
    story(
      asSam,
      Story.given(day, planned('dinner')),
      Story.when(EatPlanned.make({ ...eat, to: tuesday })),
      Story.then(day, eaten),
      Story.then(Day.ref(tuesday), dinner),
    ),
  );

  it.effect('marks the plan when the meal is there already', () =>
    story(
      asSam,
      Story.given(day, planned('dinner'), dinner),
      Story.when(EatPlanned.make(eat)),
      Story.then(day, eaten),
    ),
  );

  it.effect('refuses a moment with nothing planned, and anyone but the owner of both days', () =>
    story(
      asSam,
      Story.when(EatPlanned.make(eat)),
      Story.rejected(PlanNotFound.make()),
      Story.when(EatPlanned.make({ ...eat, to: DayId.make('alex.2026-12-21') })),
      Story.rejected(NotYours.make()),
      asAlex,
      Story.when(EatPlanned.make({ ...eat, to: DayId.make('alex.2026-12-21') })),
      Story.rejected(NotYours.make()),
    ),
  );

  it.effect('never eats another dish than the one meant', () =>
    story(
      asSam,
      Story.given(day, planned('dinner', { title: 'Pizza' })),
      Story.when(EatPlanned.make(eat)),
      Story.rejected(PlanNotFound.make()),
    ),
  );

  it.effect('puts the plan back when its meal is removed, and not when it only changes day', () =>
    story(
      asSam,
      Story.given(day, planned('dinner'), eaten, dinner),
      Story.when(MoveMeal.make({ from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon, mealType: 'dinner' })),
      Story.then(day, MealMovedAway.make({ mealId: 'm-1', to: tuesday, unread: [] })),
      Story.then(Day.ref(tuesday), dinner),
      Story.state(day, (state) => {
        expect(state.plans).toMatchObject([{ doneMealId: 'm-1' }]);
      }),
      Story.given(Day.ref(DayId.make('sam.2026-12-23')), planned('dinner'), eaten, dinner),
      Story.when(RemoveMeal.make({ day: DayId.make('sam.2026-12-23'), mealId: 'm-1' })),
      Story.then(
        Day.ref(DayId.make('sam.2026-12-23')),
        MealRemoved.make({ mealId: 'm-1', photos: [], unread: [] }),
      ),
      Story.state(Day.ref(DayId.make('sam.2026-12-23')), (state) => {
        expect(state.plans).toMatchObject([{ doneMealId: null }]);
      }),
    ),
  );
});

describe('hunger and fasts', () => {
  it.effect('keep the last answer', () =>
    story(
      asSam,
      Story.when(NoteHunger.make({ day: monday, level: 'hungry' })),
      Story.then(day, HungerNoted.make({ level: 'hungry' })),
      Story.when(NoteHunger.make({ day: monday, level: 'hungry' })),
      Story.then(day),
      Story.when(NoteFast.make({ day: monday, mealType: 'breakfast', fasted: true })),
      Story.then(day, FastNoted.make({ mealType: 'breakfast', fasted: true })),
      Story.when(NoteFast.make({ day: monday, mealType: 'breakfast', fasted: true })),
      Story.then(day),
      Story.view(DaySheet, day, { hunger: 'hungry', fasted: ['breakfast'] }),
      Story.when(NoteFast.make({ day: monday, mealType: 'breakfast', fasted: false })),
      Story.then(day, FastNoted.make({ mealType: 'breakfast', fasted: false })),
      Story.view(DaySheet, day, { fasted: [] }),
    ),
  );
});

it.effect('nobody plans or answers for someone else', () =>
  story(
    asAlex,
    Story.when(PlanMeal.make(plan)),
    Story.rejected(NotYours.make()),
    Story.when(RemovePlan.make({ day: monday, mealType: 'lunch', dish: dishOf(lentils) })),
    Story.rejected(NotYours.make()),
    Story.when(NoteHunger.make({ day: monday, level: 'ok' })),
    Story.rejected(NotYours.make()),
    Story.when(NoteFast.make({ day: monday, mealType: 'lunch', fasted: true })),
    Story.rejected(NotYours.make()),
  ),
);
