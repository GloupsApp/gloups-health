import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import { pipe } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Str from 'effect/String';

import {
  type BatchMoment,
  type BatchPlan,
  type BatchRecipe,
  type BatchSlot,
  boxPlan,
  dealBoxes,
  dishesFor,
  momentTargets,
  replaceDish,
  sessionMinutes,
  sessionShopping,
  usedFor,
  withoutStraySteps,
} from '../../src/rules/batch.ts';

const recipe = (
  title: string,
  portions: number,
  freezes = true,
  mealType: BatchMoment | null = null,
): BatchRecipe => ({
  title,
  why: '',
  mealType,
  portions,
  totalKcal: 550,
  proteinG: 35,
  carbG: 50,
  fatG: 18,
  fiberG: 8,
  appliances: ['oven'],
  freezes,
  reheat: '3 min au micro-ondes',
  finish: null,
});

const week = (days: string[]): BatchSlot[] =>
  Arr.flatMap(days, (date) => [
    { date, mealType: 'dinner' as const },
    { date, mealType: 'lunch' as const },
  ]);

const deal = (recipes: BatchRecipe[], slots: BatchSlot[]) => dealBoxes({ recipes, slots, cookDate: '2026-09-27' });

describe('dealBoxes', () => {
  it('fills every slot in time order and alternates the dishes of a moment', () => {
    const boxes = deal([recipe('Chili', 3), recipe('Curry', 3)],
      week(['2026-09-28', '2026-09-29', '2026-09-30']));

    expect(Arr.map(boxes, (box) => `${box.date} ${box.mealType}`)).toEqual([
      '2026-09-28 lunch',
      '2026-09-28 dinner',
      '2026-09-29 lunch',
      '2026-09-29 dinner',
      '2026-09-30 lunch',
      '2026-09-30 dinner',
    ]);
    for (const mealType of ['lunch', 'dinner']) {
      const moment = Arr.filter(boxes, (box) => box.mealType === mealType);
      for (let index = 1; index < moment.length; index += 1) {
        expect(moment[index]?.recipe).not.toBe(moment[index - 1]?.recipe);
      }
    }
    expect(Arr.every(boxes, (box) => box.storage === 'fridge')).toBe(true);
  });

  it('sends the boxes past the third day to the freezer, and never a dish that does not freeze', () => {
    const boxes = deal([recipe('Salade de lentilles', 2, false), recipe('Bolognaise', 3)],
      [
        { date: '2026-09-28', mealType: 'lunch' },
        { date: '2026-09-29', mealType: 'lunch' },
        { date: '2026-10-01', mealType: 'lunch' },
        { date: '2026-10-02', mealType: 'lunch' },
      ]);

    const late = Arr.filter(boxes, (box) => box.date >= '2026-10-01');
    expect(late).toHaveLength(2);
    expect(Arr.every(late, (box) => box.storage === 'freezer' && box.recipe === 1)).toBe(true);
  });

  it('leaves a slot empty when no portion is left for it', () => {
    const boxes = deal([recipe('Chili', 1)],
      week(['2026-09-28']));
    expect(boxes).toHaveLength(1);
  });

  it('fills each moment only with the dishes written for it', () => {
    const boxes = deal([
        recipe('Curry de pois chiches', 2, true, 'lunch'),
        recipe('Gratin de courgettes', 2, true, 'dinner'),
        recipe('Compote pomme cannelle', 2, true, 'snack'),
      ],
      Arr.flatMap(['2026-09-28', '2026-09-29'], (date) => [
        { date, mealType: 'lunch' as const },
        { date, mealType: 'snack' as const },
        { date, mealType: 'dinner' as const },
      ]));

    expect(boxes).toHaveLength(6);
    expect(pipe(boxes, Arr.filter((box) => box.mealType === 'lunch'), Arr.every((box) => box.recipe === 0))).toBe(true);
    expect(pipe(boxes, Arr.filter((box) => box.mealType === 'dinner'), Arr.every((box) => box.recipe === 1))).toBe(true);
    expect(pipe(boxes, Arr.filter((box) => box.mealType === 'snack'), Arr.every((box) => box.recipe === 2))).toBe(true);
  });

  it('alternates the dishes of a moment from one day to the next', () => {
    const boxes = deal([recipe('Chili', 2, true, 'lunch'), recipe('Dahl', 2, true, 'lunch')],
      Arr.map(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01'], (date) => ({ date, mealType: 'lunch' as const })));

    expect(Arr.map(boxes, (box) => box.recipe)).toEqual([0, 1, 0, 1]);
  });

  it('never puts a dish from an older session in a dessert box', () => {
    const boxes = deal([recipe('Chili', 2)],
      [
        { date: '2026-09-28', mealType: 'lunch' },
        { date: '2026-09-28', mealType: 'snack' },
      ]);

    expect(Arr.map(boxes, (box) => box.mealType)).toEqual(['lunch']);
  });
});

describe('dishesFor', () => {
  it('cooks one dish for a few boxes, two for more, and a single dessert', () => {
    expect(Arr.map([0, 2, 3, 4, 5], (boxes) => dishesFor('lunch', boxes))).toEqual([0, 1, 1, 2, 2]);
    expect(dishesFor('snack', 5)).toBe(1);
  });
});

describe('dealBoxes before the session', () => {
  it('fills no slot that comes before the cooking', () => {
    const boxes = deal([recipe('Chili', 4, true, 'lunch')],
      Arr.map(['2026-09-26', '2026-09-27', '2026-09-28'], (date) => ({ date, mealType: 'lunch' as const })));
    expect(Arr.map(boxes, (box) => box.date)).toEqual(['2026-09-27', '2026-09-28']);
  });
});

const dish = (title: string, extra: Partial<BatchRecipe> = {}): BatchRecipe =>
  ({ ...recipe(title, 4, true, 'lunch'), reheat: 'Trois minutes au micro-ondes.', ...extra });

const step = (text: string, at: number | null) => ({
  text,
  minutes: 5,
  appliance: null,
  passive: false,
  recipe: at,
});
const line = (name: string, recipes: number[], quantity: string | null = null) => ({
  name,
  quantity,
  alternative: null,
  recipes,
});

const plan: BatchPlan = {
  recipes: [dish('Chili sin carne, riz'), dish('Curry de pois chiches')],
  steps: [step('Couper', 0), step('Mijoter', 1), step('Mettre en boîtes', null)],
  shopping: [line('Riz', [0], '500 g'), line('Oignon', [0, 1]), line('Pois chiches', [1])],
};

describe('usedFor', () => {
  it('names each dish once, without what follows the comma', () => {
    expect(usedFor(plan.recipes, [0, 0, 1])).toBe('Chili sin carne, Curry de pois chiches');
  });

  it('names nothing for a line of no dish', () => {
    expect(usedFor(plan.recipes, [])).toBeNull();
    expect(usedFor(plan.recipes, [9])).toBeNull();
  });
});

describe('replaceDish', () => {
  const dahl: BatchPlan = {
    recipes: [dish('Dahl', { mealType: 'dinner', portions: 2 })],
    steps: [step('Cuire', 0)],
    shopping: [line('Lentilles', [0]), line('Oignon', [0], '2')],
  };
  const swap = (from: BatchPlan) => replaceDish({ plan: from, index: 1, dish: dahl });
  const swapped = swap(plan);

  it('keeps the moment and the portions of the dish it replaces', () => {
    expect(swapped?.recipes[1]).toMatchObject({ title: 'Dahl', mealType: 'lunch', portions: 4 });
    expect(swapped?.recipes[0]?.title).toBe('Chili sin carne, riz');
  });

  it('puts the new steps where the old ones were', () => {
    expect(Arr.map(swapped?.steps ?? [], ({ text }) => text)).toEqual(['Couper', 'Cuire', 'Mettre en boîtes']);
    expect(swapped?.steps[1]?.recipe).toBe(1);
  });

  it('puts them before the boxing when the old dish had none', () => {
    const silent = { ...plan, steps: [step('Couper', 0), step('Mettre en boîtes', null)] };

    expect(Arr.map(swap(silent)?.steps ?? [], ({ text }) => text)).toEqual([
      'Couper',
      'Cuire',
      'Mettre en boîtes',
    ]);
  });

  it('drops what only the old dish needed and adds what the new one does', () => {
    const names = Arr.map(swapped?.shopping ?? [], ({ name }) => name);

    expect(names).not.toContain('Pois chiches');
    expect(names).toContain('Lentilles');
  });

  it('merges a line the two dishes share', () => {
    expect(Option.getOrUndefined(Arr.findFirst(swapped?.shopping ?? [], ({ name }) => name === 'Oignon'))).toMatchObject({
      recipes: [0, 1],
      quantity: '2',
    });
  });

  it('has nothing to do for a dish that is not there, or without a dish to put in its place', () => {
    expect(replaceDish({ plan, index: 2, dish: dahl })).toBeNull();
    expect(replaceDish({ plan, index: 1, dish: { ...dahl, recipes: [] } })).toBeNull();
  });
});

describe('withoutStraySteps', () => {
  it('removes a step that names a dish that does not exist', () => {
    const written = { ...plan, steps: [step('Couper', 0), step('Fantôme', 5), step('Fin', null)] };

    expect(Arr.map(withoutStraySteps(written).steps, ({ text }) => text)).toEqual(['Couper', 'Fin']);
  });
});

describe('momentTargets', () => {
  const budget = { baseKcal: 2000, proteinG: 100, carbG: 250, fatG: 70, fiberG: 30 };
  const slots = [
    { date: '2026-09-07', mealType: 'lunch' as const },
    { date: '2026-09-30', mealType: 'lunch' as const },
  ];

  const targets = momentTargets({ slots, cookDate: '2026-09-06', budget, skipped: [] });

  it('leaves out the moments with no box', () => {
    expect(Arr.map(targets, ({ mealType }) => mealType)).toEqual(['lunch']);
  });

  it('counts only the boxes eaten soon enough for the fridge', () => {
    const [lunch] = targets;

    expect(lunch?.boxes).toBe(2);
    expect(lunch?.fridgeBoxes).toBe(1);
  });

  it('sizes a box as the same meal cooked on the day', () => {
    // 0.28 of a day whose parts, extras included, add up to one.
    expect(targets[0]).toMatchObject({ dishes: 1, kcalPerBox: 560, proteinPerBox: 28, carbPerBox: 70 });
  });
});

describe('sessionMinutes', () => {
    it('counts half an hour a dish, and half that in the box', () => {
    expect(sessionMinutes([{ dishes: 2 }], false)).toBe(90);
    expect(sessionMinutes([{ dishes: 2 }], true)).toBe(60);
  });

  it('never asks for more than three hours', () => {
    expect(sessionMinutes([{ dishes: 20 }], false)).toBe(180);
  });
});

describe('boxPlan', () => {
  const box = { batchId: 'batch-1', recipe: dish('Chili sin carne, riz'), storage: 'freezer', language: 'fr' } as const;

  it('tells where the box waits and how it comes back, with nothing to buy or to cook', () => {
    expect(boxPlan(box)).toMatchObject({
      title: 'Chili sin carne, riz',
      totalKcal: 550,
      batchId: 'batch-1',
      doneMealId: null,
      ingredients: [],
      steps: [],
      note: 'Au congélateur, à passer au frigo la veille au soir. Trois minutes au micro-ondes.',
    });
  });

  it('ends with what is added on the day', () => {
    const recipe = dish('Chili', { finish: 'la feta' });
    expect(boxPlan({ ...box, recipe, storage: 'fridge' }).note).toBe(
      'Au frigo. Trois minutes au micro-ondes. Au moment de manger: la feta.',
    );
  });

  it('writes the lid in English for a person who reads English', () => {
    const note = (storage: 'fridge' | 'freezer') => boxPlan({ ...box, storage, language: 'en' }).note ?? '';

    expect(Str.startsWith(note('freezer'), 'In the freezer. Move it to the fridge the night before. ')).toBe(true);
    expect(Str.startsWith(note('fridge'), 'In the fridge. ')).toBe(true);
    expect(note('freezer')).not.toContain('Au ');
  });
});

describe('sessionShopping', () => {
  it('splits what to buy from what is already waiting, and skips the pantry', () => {
    const { fresh, joining } = sessionShopping({ plan, waiting: ['oignon'], pantry: ['riz'] });

    expect(Arr.map(fresh, ({ name }) => name)).toEqual(['Pois chiches']);
    expect(Arr.map(joining, ({ name }) => name)).toEqual(['Oignon']);
    expect(joining[0]?.usedFor).toBe('Chili sin carne, Curry de pois chiches');
  });
});

describe('sessionShopping in English', () => {
  const english = {
    recipes: [dish('Chili sin carne, rice'), dish('Chickpea curry')],
    shopping: [line('Rice', [0], '500 g'), line('Onion', [0, 1]), line('Chickpeas', [1])],
  };

  it('splits what to buy from what is already waiting, and skips the pantry', () => {
    const { fresh, joining } = sessionShopping({ plan: english, waiting: ['onion'], pantry: ['rice'] });

    expect(Arr.map(fresh, ({ name }) => name)).toEqual(['Chickpeas']);
    expect(Arr.map(joining, ({ name }) => name)).toEqual(['Onion']);
    expect(joining[0]?.usedFor).toBe('Chili sin carne, Chickpea curry');
  });
});
