import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import { groupByMoment } from './moment';
import type { Meal, MealType } from './meal';

const meal = (mealType: MealType, hour: number, totalKcal: number, title: string = mealType): Meal => ({
  id: `${mealType}-${hour}`,
  eatenAt: DateTime.toDateUtc(DateTime.makeUnsafe({ year: 2026, month: 9, day: 13, hour, minute: 0 })),
  mealType,
  source: 'photo',
  status: 'analyzed',
  title,
  totalKcal,
  kcalLow: totalKcal,
  kcalHigh: totalKcal,
  proteinG: 0,
  carbG: 0,
  fatG: 0,
  fiberG: 0,
  alcoholG: 0,
  hasPhoto: false,
  photos: [],
  scale: null,
  scaleFactor: 1,
  eatenShare: 1,
  model: null,
  items: [],
});

describe('groupByMoment', () => {
  it('reads the day as it was eaten, not as it was photographed', () => {
    // The breakfast was logged at noon, which is the ordinary case.
    const groups = groupByMoment([
      meal('lunch', 12, 532),
      meal('breakfast', 12, 412),
      meal('dinner', 19, 512),
    ]);

    // Latest first: the dinner just eaten is the first thing read.
    expect(Arr.map(groups, (group) => group.mealType)).toEqual(['dinner', 'lunch', 'breakfast']);
  });

  it('leaves a snack where its clock puts it', () => {
    const groups = groupByMoment([
      meal('breakfast', 8, 412),
      meal('snack', 10, 72),
      meal('lunch', 12, 532),
      meal('snack', 16, 58),
      meal('dinner', 19, 512),
    ]);

    expect(Arr.map(groups, (group) => group.mealType)).toEqual([
      'dinner',
      'snack',
      'lunch',
      'snack',
      'breakfast',
    ]);
  });

  it('gathers what follows into one section and adds it up', () => {
    const groups = groupByMoment([
      meal('lunch', 12, 532, 'Œufs, patate douce'),
      meal('lunch', 13, 96, 'Yaourt'),
      meal('snack', 16, 58),
      meal('snack', 17, 42),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].totalKcal).toBe(100);
    expect(groups[1].meals).toHaveLength(2);
    expect(groups[1].totalKcal).toBe(628);
    // Inside a section too: the yoghurt was eaten after the plate.
    expect(groups[1].meals[0].title).toBe('Yaourt');
  });

  it('keeps a late snack after the dinner it followed', () => {
    const groups = groupByMoment([meal('dinner', 19, 512), meal('snack', 22, 120)]);
    expect(Arr.map(groups, (group) => group.mealType)).toEqual(['snack', 'dinner']);
  });

  it('leaves out what never came back from the model', () => {
    const failed = { ...meal('lunch', 12, 0), status: 'failed' as const };
    expect(groupByMoment([failed, meal('dinner', 19, 512)])).toHaveLength(1);
  });

  it('keeps the snacks after a lunch above a breakfast noted later still', () => {
    const groups = groupByMoment([meal('lunch', 12, 532), meal('snack', 14, 72), meal('breakfast', 15, 412)]);
    expect(Arr.map(groups, (group) => group.mealType)).toEqual(['snack', 'lunch', 'breakfast']);
  });

  it('reads the same day whatever order the meals come in', () => {
    const day = [
      meal('snack', 16, 58),
      meal('dinner', 19, 512),
      meal('snack', 10, 72),
      meal('lunch', 12, 532),
      meal('breakfast', 8, 412),
    ];
    const expected = ['dinner', 'snack', 'lunch', 'snack', 'breakfast'];

    expect(Arr.map(groupByMoment(day), (group) => group.mealType)).toEqual(expected);
    expect(Arr.map(groupByMoment([...day].reverse()), (group) => group.mealType)).toEqual(expected);
  });

  it('gives a moment one section, its meals still apart, and the snack between them after it', () => {
    const groups = groupByMoment([meal('breakfast', 7, 300), meal('snack', 9, 80), meal('breakfast', 11, 200)]);

    expect(Arr.map(groups, (group) => group.mealType)).toEqual(['snack', 'breakfast']);
    expect(Arr.map(groups[1].meals, (each) => each.totalKcal)).toEqual([200, 300]);
    expect(groups[1].totalKcal).toBe(500);
  });

  it('places a meal still being read like any other', () => {
    const pending = { ...meal('lunch', 12, 0), status: 'pending' as const };
    const groups = groupByMoment([meal('snack', 16, 58), pending, meal('breakfast', 8, 412)]);
    expect(Arr.map(groups, (group) => group.mealType)).toEqual(['snack', 'lunch', 'breakfast']);
  });

  it('keeps meals noted the same minute as separate meals', () => {
    const first = { ...meal('snack', 16, 58, 'Pomme'), id: 'a' };
    const second = { ...meal('snack', 16, 42, 'Yaourt'), id: 'b' };
    const groups = groupByMoment([first, meal('lunch', 16, 532), second]);

    expect(Arr.map(groups, (group) => group.mealType)).toEqual(['lunch', 'snack']);
    expect(Arr.map(groups[1].meals, (each) => each.id)).toEqual(['b', 'a']);
  });
});
