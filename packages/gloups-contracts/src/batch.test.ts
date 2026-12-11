import * as Arr from 'effect/Array';
import { pipe } from 'effect/Function';
import { safeParse } from './schema';
import { batchRequestSchema, dealBoxes, dishesFor, type BatchMoment, type BatchRecipe, type BatchSlot } from './batch';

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

describe('dealBoxes', () => {
  it('fills every slot in time order and alternates the dishes of a moment', () => {
    const boxes = dealBoxes(
      [recipe('Chili', 3), recipe('Curry', 3)],
      week(['2026-09-28', '2026-09-29', '2026-09-30']),
      '2026-09-27',
    );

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
        expect(moment[index].recipe).not.toBe(moment[index - 1].recipe);
      }
    }
    expect(Arr.every(boxes, (box) => box.storage === 'fridge')).toBe(true);
  });

  it('sends the boxes past the third day to the freezer, and never a dish that does not freeze', () => {
    const boxes = dealBoxes(
      [recipe('Salade de lentilles', 2, false), recipe('Bolognaise', 3)],
      [
        { date: '2026-09-28', mealType: 'lunch' },
        { date: '2026-09-29', mealType: 'lunch' },
        { date: '2026-10-01', mealType: 'lunch' },
        { date: '2026-10-02', mealType: 'lunch' },
      ],
      '2026-09-27',
    );

    const late = Arr.filter(boxes, (box) => box.date >= '2026-10-01');
    expect(late).toHaveLength(2);
    expect(Arr.every(late, (box) => box.storage === 'freezer' && box.recipe === 1)).toBe(true);
  });

  it('leaves a slot empty when no portion is left for it', () => {
    const boxes = dealBoxes([recipe('Chili', 1)], week(['2026-09-28']), '2026-09-27');
    expect(boxes).toHaveLength(1);
  });

  it('fills each moment only with the dishes written for it', () => {
    const boxes = dealBoxes(
      [
        recipe('Curry de pois chiches', 2, true, 'lunch'),
        recipe('Gratin de courgettes', 2, true, 'dinner'),
        recipe('Compote pomme cannelle', 2, true, 'snack'),
      ],
      Arr.flatMap(['2026-09-28', '2026-09-29'], (date) => [
        { date, mealType: 'lunch' as const },
        { date, mealType: 'snack' as const },
        { date, mealType: 'dinner' as const },
      ]),
      '2026-09-27',
    );

    expect(boxes).toHaveLength(6);
    expect(pipe(boxes, Arr.filter((box) => box.mealType === 'lunch'), Arr.every((box) => box.recipe === 0))).toBe(true);
    expect(pipe(boxes, Arr.filter((box) => box.mealType === 'dinner'), Arr.every((box) => box.recipe === 1))).toBe(true);
    expect(pipe(boxes, Arr.filter((box) => box.mealType === 'snack'), Arr.every((box) => box.recipe === 2))).toBe(true);
  });

  it('alternates the dishes of a moment from one day to the next', () => {
    const boxes = dealBoxes(
      [recipe('Chili', 2, true, 'lunch'), recipe('Dahl', 2, true, 'lunch')],
      Arr.map(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01'], (date) => ({ date, mealType: 'lunch' as const })),
      '2026-09-27',
    );

    expect(Arr.map(boxes, (box) => box.recipe)).toEqual([0, 1, 0, 1]);
  });

  it('never puts a dish from an older session in a dessert box', () => {
    const boxes = dealBoxes(
      [recipe('Chili', 2)],
      [
        { date: '2026-09-28', mealType: 'lunch' },
        { date: '2026-09-28', mealType: 'snack' },
      ],
      '2026-09-27',
    );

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
    const boxes = dealBoxes(
      [recipe('Chili', 4, true, 'lunch')],
      Arr.map(['2026-09-26', '2026-09-27', '2026-09-28'], (date) => ({ date, mealType: 'lunch' as const })),
      '2026-09-27',
    );
    expect(Arr.map(boxes, (box) => box.date)).toEqual(['2026-09-27', '2026-09-28']);
  });
});

describe('batchRequestSchema', () => {
  const slots = [
    { date: '2026-09-28', mealType: 'lunch' },
    { date: '2026-09-29', mealType: 'lunch' },
  ];

  it('takes slots from the cooking day on', () => {
    expect(safeParse(batchRequestSchema, { cookDate: '2026-09-28', slots }).success).toBe(true);
  });

  it('refuses a slot before the cooking day, and an impossible date', () => {
    expect(safeParse(batchRequestSchema, { cookDate: '2026-09-29', slots }).success).toBe(false);
    expect(safeParse(batchRequestSchema, { cookDate: '2026-02-30', slots }).success).toBe(false);
  });
});
