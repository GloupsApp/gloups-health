import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { BatchAnswer } from '../../src/Ai/BatchAnswer.ts';
import { Estimated, Estimation } from '../../src/Ai/Estimation.ts';
import { MealIdeas, WeekAnswer } from '../../src/Ai/MealIdea.ts';
import { TipAnswer } from '../../src/Ai/TipAnswer.ts';
import { type BatchPlan, dealBoxes, replaceDish, sessionShopping } from '../../src/rules/batch.ts';
import { toEstimation } from '../../src/rules/meal.ts';
import { planOf } from '../../src/rules/planned.ts';

/** What the model wrote, or null when it is no answer. */
const read = <A, E>(schema: Schema.Codec<A, E>, answer: unknown): A | null =>
  Option.getOrNull(Schema.decodeUnknownOption(schema)(answer));

const rice = {
  name: 'Riz basmati',
  quantity: 180,
  unit: 'g',
  grams: 180,
  ciqualCode: 9104,
  kcal: 240,
  proteinG: 5,
  carbG: 52,
  fatG: 0.5,
  fiberG: 1.4,
  alcoholG: 0,
  alternatives: [{ name: 'Quinoa', kcal: 210, proteinG: 8, carbG: 38, fatG: 3, fiberG: 4 }],
  confidence: 0.7,
};
const plate = { title: 'Riz', mealType: 'dinner', items: [rice], uncertainty: 0.11, notFood: false, scale: '' };

describe('an estimation', () => {
  it('reads what the model may leave out as nothing hidden and no alcohol', () => {
    const [food] = read(Estimation, plate)?.items ?? [];
    expect(food?.hidden).toBe(false);
    expect(food?.alternatives[0]?.alcoholG).toBe(0);
  });

  it.each([
    ['no food at all', { items: [] }],
    ['more foods than a plate holds', { items: Arr.replicate(rice, 21) }],
    ['a range wider than the meal', { uncertainty: 0.9 }],
    ['no word on the scale', { scale: undefined }],
    ['a food with a macro missing', { items: [{ ...rice, fiberG: undefined }] }],
    ['a food with no name', { items: [{ ...rice, name: '' }] }],
  ])('refuses %s', (_, change) => {
    expect(read(Estimation, { ...plate, ...change })).toBeNull();
  });

  it('takes a meal of the journal back, so it can be corrected', () => {
    const { name, confidence, ciqualCode: _code, alternatives: _alternatives, ...portion } = rice;
    const line = { id: 'm.0', name, confidence, hidden: true, portion, alternatives: [] };
    // The two shapes must fit for the compiler as well.
    const previous: Estimation = toEstimation({ title: 'Riz', mealType: 'dinner', items: [line] });
    expect(read(Estimation, previous)).toEqual(previous);
  });

  it('is kept with the model that made it, and a stale copy counts as absent', () => {
    expect(read(Estimated, { estimation: plate, model: 'words' })?.model).toBe('words');
    expect(read(Estimated, { estimation: { ...plate, notFood: undefined }, model: 'words' })).toBeNull();
  });
});

const idea = {
  title: 'Omelette aux herbes',
  why: 'Baveuse et parfumée',
  minutes: 10,
  totalKcal: 420,
  proteinG: 28,
  carbG: 4,
  fatG: 32,
  fiberG: 1,
  ingredients: [{ name: 'œufs', quantity: '3' }],
};

describe('a meal written for a slot', () => {
  it('fills in what was left out, and is a plan once named so', () => {
    const [written] = read(MealIdeas, { ideas: [idea] })?.ideas ?? [];
    expect(written).toMatchObject({ appliances: [], steps: [], ingredients: [{ quantity: '3', alternative: null }] });
    if (written === undefined) return;
    const { why, appliances: _appliances, ...plan } = written;
    expect(planOf({ ...plan, description: why })).toMatchObject({ minutes: 10, description: 'Baveuse et parfumée' });
  });

  it('names its slot in a week', () => {
    expect(read(WeekAnswer, { meals: [{ ...idea, slot: 2 }] })?.meals[0]?.slot).toBe(2);
    expect(read(WeekAnswer, { meals: [idea] })).toBeNull();
  });
});

const session = {
  recipes: [
    {
      title: 'Chili, riz',
      portions: 2,
      totalKcal: 550,
      proteinG: 35,
      carbG: 50,
      fatG: 18,
      fiberG: 8,
      appliances: ['hob'],
      freezes: true,
      reheat: '3 min au micro-ondes',
      finish: null,
    },
  ],
  steps: [{ text: 'Mijote', minutes: 40, appliance: 'hob', passive: true, recipe: 0 }],
  shopping: [{ name: 'haricots rouges' }],
};

describe('a session', () => {
  it('is what the rules deal, buy and rewrite', () => {
    const plan: BatchPlan | null = read(BatchAnswer, session);
    if (plan === null) return expect.unreachable('a session with nothing but defaults left out');
    expect(plan.recipes[0]).toMatchObject({ why: '', mealType: null });

    const slots = [{ date: '2026-09-28', mealType: 'lunch' as const }];
    expect(dealBoxes({ recipes: plan.recipes, slots, cookDate: '2026-09-27' })).toHaveLength(1);
    expect(sessionShopping({ plan, waiting: [], pantry: [] }).fresh).toHaveLength(1);
    expect(replaceDish({ plan, index: 0, dish: plan })?.recipes).toHaveLength(1);
  });

  it.each([
    ['cooked on nothing we know', { recipes: [{ ...session.recipes[0], appliances: ['bbq'] }] }],
    ['a dish for the breakfast', { recipes: [{ ...session.recipes[0], mealType: 'breakfast' }] }],
    ['a step that takes no time', { steps: [{ ...session.steps[0], minutes: 0 }] }],
  ])('refuses %s', (_, change) => {
    expect(read(BatchAnswer, { ...session, ...change })).toBeNull();
  });
});

describe('the tips of a meal', () => {
  const tip = { text: 'Garde la moitié de la sauce', kind: 'resize', line: 1, quantity: 20, name: '' };

  it('may be none, and are three at most', () => {
    expect(read(TipAnswer, { tips: [] })?.tips).toEqual([]);
    expect(read(TipAnswer, { tips: [tip, tip, tip] })?.tips).toHaveLength(3);
    expect(read(TipAnswer, { tips: [tip, tip, tip, tip] })).toBeNull();
  });

  it('count the lines from one', () => {
    expect(read(TipAnswer, { tips: [{ ...tip, line: 0 }] })).toBeNull();
  });
});
