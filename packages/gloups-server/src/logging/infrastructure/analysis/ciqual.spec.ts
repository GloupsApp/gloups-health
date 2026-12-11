import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, String as Str } from 'effect';
import { byCode, CIQUAL_TOOL, ciqualTool, describeCandidates, ground, groundItem, search } from './ciqual';

describe('ciqual search', () => {
  it('finds a cooked food from plain words, accents or not', () => {
    const names = Arr.map(search('patate douce cuite'), (food) => food.name);
    expect(names[0]).toBe('Patate douce, cuite');
  });

  it('prefers the plain entry among names that match every word', () => {
    expect(search('riz blanc cuit')[0].name).toBe('Riz blanc, cuit, non salé');
  });

  it('reads the feta the model spells its own way', () => {
    expect(Arr.some(search('féta émiettée'), (food) => /feta/i.test(food.name))).toBe(true);
  });

  it('carries the figures per hundred grams', () => {
    const rice = byCode(9104);
    expect(rice).toMatchObject({ name: 'Riz blanc, cuit, non salé', kcal: 145 });
    expect(rice?.carbG).toBeCloseTo(31.8);
  });

  it('knows honey is not water', () => {
    const honey = byCode(31008);
    expect(honey?.name).toBe('Miel');
    expect(honey?.kcal).toBeGreaterThan(300);
  });

  it('carries no food it would ground to zero', () => {
    expect(Arr.every(search('vin doux'), (food) => food.kcal > 0)).toBe(true);
  });

  it('describes candidates the way the tool answers', () => {
    const text = describeCandidates(['patate douce cuite', 'zzzz']);
    expect(text).toContain('code 4102: Patate douce, cuite (63 kcal');
    expect(text).toContain('zzzz: rien de proche dans Ciqual');
  });
});

describe('ciqual search in English', () => {
  it('finds a cooked food from its English name', () => {
    expect(search('cooked sweet potato', 4, 'en')[0]).toMatchObject({ code: 4102, nameEn: 'Sweet potato, cooked' });
  });

  it('carries both names of an entry', () => {
    expect(byCode(9104)).toMatchObject({ name: 'Riz blanc, cuit, non salé', nameEn: 'Rice, cooked, unsalted' });
  });

  it('reads past the little words of an English name', () => {
    expect(search('a glass of the whole milk', 4, 'en')[0].nameEn).toBe('Milk, whole, UHT');
  });

  it('falls back on the French names when no English one is close', () => {
    expect(search('patate douce cuite', 4, 'en')[0].code).toBe(4102);
  });

  it('describes candidates in English', () => {
    const text = describeCandidates(['cooked sweet potato', 'zzzz'], 'en');
    expect(text).toContain('code 4102: Sweet potato, cooked (63 kcal, 1.69 g protein');
    expect(text).toContain('per 100 g)');
    expect(text).toContain('zzzz: nothing close in Ciqual');
  });

  it('keeps the French tool as it was and asks the English one for English names', () => {
    expect(ciqualTool('fr')).toBe(CIQUAL_TOOL);
    expect(CIQUAL_TOOL.description).toContain('en français, avec sa cuisson: "riz blanc cuit"');
    expect(ciqualTool('en').name).toBe('ciqual');
    expect(ciqualTool('en').description).toContain('in English, with how it is cooked');
  });

  it('answers the English tool in English', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const answer = yield* ciqualTool('en').handler({ names: ['cooked sweet potato'] });
        expect(answer).toContain('Sweet potato, cooked');
      }),
    ));
});

/** A photo line matched to white rice, its figures left to the table. */
const rice = {
  name: 'Riz blanc',
  quantity: 200,
  unit: 'g',
  grams: 200,
  ciqualCode: 9104,
  hidden: false,
  kcal: null,
  proteinG: null,
  carbG: null,
  fatG: null,
  fiberG: null,
  alcoholG: null,
  alternatives: [],
  confidence: 0.9,
};

describe('ciqual grounding', () => {
  it('fills the figures a photo leaves to the table', () => {
    expect(groundItem(rice)).toMatchObject({
      kcal: 290,
      proteinG: 5.8,
      carbG: 63.6,
      fatG: 0.8,
      fiberG: 1.6,
      alcoholG: 0,
      confidence: 0.9,
    });
  });

  it('keeps the model figures when no code was given', () => {
    const guessed = { ...rice, ciqualCode: null, kcal: 300, proteinG: 6, carbG: 65, fatG: 1, fiberG: 2, alcoholG: 0 };
    expect(groundItem(guessed)).toEqual(guessed);
  });

  it('drops a code the table does not know and keeps the guess', () => {
    const unknown = { ...rice, ciqualCode: 99999999, kcal: 300, proteinG: 6, carbG: 65, fatG: 1, fiberG: 2, alcoholG: 0 };
    expect(groundItem(unknown)).toEqual({ ...unknown, ciqualCode: null });
  });

  it('shows a line left without any figure as a doubt, not as nothing', () => {
    expect(groundItem({ ...rice, ciqualCode: 99999999 })).toMatchObject({
      ciqualCode: null,
      kcal: 0,
      confidence: 0.25,
    });
  });

  it('grounds a whole estimation line by line', () => {
    const estimation = {
      title: 'Riz',
      mealType: 'lunch' as const,
      items: [rice],
      uncertainty: 0.1,
      notFood: false,
      scale: '',
    };
    expect(ground(estimation).items[0].kcal).toBe(290);
  });

  it('puts the food itself before dishes made with it, in English', () => {
    expect(search('butter', 4, 'en')[0]?.nameEn).toMatch(/^Butter,/);
    expect(Arr.every(search('cooked rice', 4, 'en'), (food) => Str.startsWith(food.nameEn, 'Rice'))).toBe(true);
  });

  it('keeps the French order as it was', () => {
    expect(Arr.map(search('beurre', 4, 'fr'), (food) => food.code)).toEqual([20195, 16400, 16403, 16030]);
  });
});
