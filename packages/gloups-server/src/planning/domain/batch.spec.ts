import { describe, expect, it } from 'bun:test';
import type { Batch, BatchAnswer, BatchRecipe } from '@gloups/contracts';
import { Array as Arr, Option, String as Str } from 'effect';
import {
  boxContent,
  momentTargets,
  replaceDish,
  sessionMinutes,
  sessionShopping,
  usedFor,
  withoutStraySteps,
  type BatchMomentTarget,
} from './batch';

const recipe = (title: string, extra: Partial<BatchRecipe> = {}) =>
  ({
    title,
    mealType: 'lunch',
    portions: 4,
    totalKcal: 500,
    proteinG: 30,
    carbG: 50,
    fatG: 15,
    fiberG: 8,
    reheat: 'Trois minutes au micro-ondes.',
    finish: null,
    ...extra,
  }) as BatchRecipe;

const step = (text: string, at: number | null) => ({ recipe: at, text }) as BatchAnswer['steps'][number];
const line = (name: string, recipes: number[], quantity: string | null = null) =>
  ({ name, quantity, alternative: null, recipes }) as BatchAnswer['shopping'][number];

const plan: BatchAnswer = {
  recipes: [recipe('Chili sin carne, riz'), recipe('Curry de pois chiches')],
  steps: [step('Couper', 0), step('Mijoter', 1), step('Mettre en boîtes', null)],
  shopping: [line('Riz', [0], '500 g'), line('Oignon', [0, 1]), line('Pois chiches', [1])],
};

const batch = {
  ...plan,
  id: 'batch-1',
  cookDate: '2026-09-06',
  minutes: 90,
  people: 1,
  boxes: [],
  confirmed: false,
  inBox: false,
} as Batch;

describe('usedFor', () => {
  it('names each dish once, without what follows the comma', () => {
    expect(usedFor(batch, [0, 0, 1])).toBe('Chili sin carne, Curry de pois chiches');
  });

  it('names nothing for a line of no dish', () => {
    expect(usedFor(batch, [])).toBeNull();
    expect(usedFor(batch, [9])).toBeNull();
  });
});

describe('replaceDish', () => {
  const dish: BatchAnswer = {
    recipes: [recipe('Dahl', { mealType: 'dinner', portions: 2 })],
    steps: [step('Cuire', 0)],
    shopping: [line('Lentilles', [0]), line('Oignon', [0], '2')],
  };
  const swapped = replaceDish(plan, 1, dish);

  it('keeps the moment and the portions of the dish it replaces', () => {
    expect(swapped.recipes[1]).toMatchObject({ title: 'Dahl', mealType: 'lunch', portions: 4 });
    expect(swapped.recipes[0]?.title).toBe('Chili sin carne, riz');
  });

  it('puts the new steps where the old ones were', () => {
    expect(Arr.map(swapped.steps, ({ text }) => text)).toEqual(['Couper', 'Cuire', 'Mettre en boîtes']);
    expect(swapped.steps[1]?.recipe).toBe(1);
  });

  it('puts them before the boxing when the old dish had none', () => {
    const silent = { ...plan, steps: [step('Couper', 0), step('Mettre en boîtes', null)] };

    expect(Arr.map(replaceDish(silent, 1, dish).steps, ({ text }) => text)).toEqual([
      'Couper',
      'Cuire',
      'Mettre en boîtes',
    ]);
  });

  it('drops what only the old dish needed and adds what the new one does', () => {
    const names = Arr.map(swapped.shopping, ({ name }) => name);

    expect(names).not.toContain('Pois chiches');
    expect(names).toContain('Lentilles');
  });

  it('merges a line the two dishes share', () => {
    expect(Option.getOrUndefined(Arr.findFirst(swapped.shopping, ({ name }) => name === 'Oignon'))).toMatchObject({
      recipes: [0, 1],
      quantity: '2',
    });
  });
});

describe('withoutStraySteps', () => {
  it('removes a step that names a dish that does not exist', () => {
    const written = { ...plan, steps: [step('Couper', 0), step('Fantôme', 5), step('Fin', null)] };

    expect(Arr.map(withoutStraySteps(written).steps, ({ text }) => text)).toEqual(['Couper', 'Fin']);
  });
});

describe('momentTargets', () => {
  const budget = { baseBudgetKcal: 2000, proteinG: 100, carbG: 250, fatG: 70, fiberG: 30 };
  const slots = [
    { date: '2026-09-07', mealType: 'lunch' as const },
    { date: '2026-09-30', mealType: 'lunch' as const },
  ];

  it('leaves out the moments with no box', () => {
    expect(Arr.map(momentTargets(slots, '2026-09-06', budget, []), ({ mealType }) => mealType)).toEqual(['lunch']);
  });

  it('counts only the boxes eaten soon enough for the fridge', () => {
    const [lunch] = momentTargets(slots, '2026-09-06', budget, []);

    expect(lunch?.boxes).toBe(2);
    expect(lunch?.fridgeBoxes).toBe(1);
  });
});

describe('sessionMinutes', () => {
  const moment = (dishes: number) => ({ dishes }) as BatchMomentTarget;

  it('counts half an hour a dish, and half that in the box', () => {
    expect(sessionMinutes([moment(2)], false)).toBe(90);
    expect(sessionMinutes([moment(2)], true)).toBe(60);
  });

  it('never asks for more than three hours', () => {
    expect(sessionMinutes([moment(20)], false)).toBe(180);
  });
});

describe('boxContent', () => {
  const box = { recipe: 0, date: '2026-09-07', mealType: 'lunch', storage: 'freezer' } as Batch['boxes'][number];

  it('tells where the box waits, with no ingredients of its own', () => {
    const content = boxContent(batch, box, 'fr');

    expect(content.note).toContain('Au congélateur');
    expect(content.ingredients).toEqual([]);
    expect(content.batchId).toBe('batch-1');
  });

  it('writes the lid in English for a person who reads English', () => {
    const note = boxContent(batch, box, 'en').note ?? '';

    expect(Str.startsWith(note, 'In the freezer. Move it to the fridge the night before. ')).toBe(true);
    expect(note).not.toContain('Au ');
    const fridgeNote = boxContent(batch, { ...box, storage: 'fridge' }, 'en').note ?? '';
    expect(Str.startsWith(fridgeNote, 'In the fridge. ')).toBe(true);
  });

  it('leaves what the slot says of the dish alone', () => {
    expect(boxContent(batch, box, 'fr')).not.toHaveProperty('steps');
    expect(boxContent(batch, box, 'fr')).not.toHaveProperty('description');
  });
});

describe('sessionShopping', () => {
  it('splits what to buy from what is already waiting, and skips the pantry', () => {
    const { fresh, joining } = sessionShopping(batch, ['oignon'], ['riz']);

    expect(Arr.map(fresh, ({ name }) => name)).toEqual(['Pois chiches']);
    expect(Arr.map(joining, ({ name }) => name)).toEqual(['Oignon']);
    expect(joining[0]?.usedFor).toBe('Chili sin carne, Curry de pois chiches');
  });
});

describe('sessionShopping in English', () => {
  const english = {
    ...batch,
    recipes: [recipe('Chili sin carne, rice'), recipe('Chickpea curry')],
    shopping: [line('Rice', [0], '500 g'), line('Onion', [0, 1]), line('Chickpeas', [1])],
  } as Batch;

  it('splits what to buy from what is already waiting, and skips the pantry', () => {
    const { fresh, joining } = sessionShopping(english, ['onion'], ['rice']);

    expect(Arr.map(fresh, ({ name }) => name)).toEqual(['Chickpeas']);
    expect(Arr.map(joining, ({ name }) => name)).toEqual(['Onion']);
    expect(joining[0]?.usedFor).toBe('Chili sin carne, Chickpea curry');
  });
});
