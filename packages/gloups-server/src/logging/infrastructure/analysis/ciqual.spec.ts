import { describe, expect, it } from 'bun:test';
import { byCode, describeCandidates, ground, groundItem, search } from './ciqual';

describe('ciqual search', () => {
  it('finds a cooked food from plain words, accents or not', () => {
    const names = search('patate douce cuite').map((food) => food.name);
    expect(names[0]).toBe('Patate douce, cuite');
  });

  it('prefers the plain entry among names that match every word', () => {
    expect(search('riz blanc cuit')[0].name).toBe('Riz blanc, cuit, non salé');
  });

  it('reads the feta the model spells its own way', () => {
    expect(search('féta émiettée').some((food) => /feta/i.test(food.name))).toBe(true);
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
    expect(search('vin doux').every((food) => food.kcal > 0)).toBe(true);
  });

  it('describes candidates the way the tool answers', () => {
    const text = describeCandidates(['patate douce cuite', 'zzzz']);
    expect(text).toContain('code 4102: Patate douce, cuite (63 kcal');
    expect(text).toContain('zzzz: rien de proche dans Ciqual');
  });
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
});
