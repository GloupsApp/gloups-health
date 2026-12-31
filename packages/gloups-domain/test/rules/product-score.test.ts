import { describe, expect, it } from '@effect/vitest';

import { scoreProduct, type ScoreInput } from '../../src/rules/product-score.ts';

const clean: ScoreInput = {
  nutriscoreGrade: 'a',
  novaGroup: 1,
  additives: [],
  organic: true,
};

describe('scoreProduct', () => {
  it('gives a clean organic whole food the full hundred', () => {
    expect(scoreProduct(clean)).toMatchObject({ value: 100, band: 'excellent' });
  });

  it('lands an ultra-processed spread with a bad Nutri-Score in the red', () => {
    // Nutella: Nutri-Score E, NOVA 4, lecithins as the only additive.
    const score = scoreProduct({
      nutriscoreGrade: 'e',
      novaGroup: 4,
      additives: [{ code: 'e322', risk: 'unknown' }],
      organic: false,
    });

    expect(score).toMatchObject({ value: 23, band: 'bad', nutrition: 0, processing: 0 });
  });

  it('keeps a product with an additive the EFSA flags out of the green', () => {
    const score = scoreProduct({
      ...clean,
      additives: [{ code: 'e250', risk: 'high' }],
    });

    expect(score?.value).toBe(49);
    expect(score?.band).toBe('poor');
    expect(score?.cappedBy).toBe('e250');
  });

  it('does not mention a cap that changed nothing', () => {
    const score = scoreProduct({
      nutriscoreGrade: 'e',
      novaGroup: 4,
      additives: [{ code: 'e250', risk: 'high' }],
      organic: false,
    });

    expect(score?.value).toBeLessThan(49);
    expect(score?.cappedBy).toBeNull();
  });

  it('counts several harmless additives, but stops short of wiping the mark', () => {
    const many = scoreProduct({
      ...clean,
      organic: false,
      additives: Array.from({ length: 8 }, (_, index) => ({
        code: `e${index}`,
        risk: 'unknown' as const,
      })),
    });

    expect(many?.additives).toBe(19);
  });

  it('says nothing rather than guessing when the Nutri-Score is missing', () => {
    expect(scoreProduct({ ...clean, nutriscoreGrade: null })).toBeNull();
  });

  it('assumes nothing about processing when the group is unknown', () => {
    expect(scoreProduct({ ...clean, novaGroup: null })?.processing).toBe(10);
  });

  it('does not let a diet soda pass for good food', () => {
    // Nutri-Score C on the drinks scale, ultra-processed, four benign additives.
    const score = scoreProduct({
      nutriscoreGrade: 'c',
      novaGroup: 4,
      additives: [
        { code: 'e150d', risk: 'none' },
        { code: 'e331', risk: 'unknown' },
        { code: 'e951', risk: 'none' },
        { code: 'e960c', risk: 'unknown' },
      ],
      organic: false,
    });

    expect(score?.band).toBe('poor');
    expect(score?.value).toBeLessThan(50);
  });
});

describe('scoreProduct grades', () => {
  it('reads a capital grade like a small one', () => {
    expect(scoreProduct({ ...clean, nutriscoreGrade: 'A' })?.value).toBe(100);
  });

  it('gives no figure for a grade that is not one', () => {
    expect(scoreProduct({ ...clean, nutriscoreGrade: 'constructor' })).toBeNull();
    expect(scoreProduct({ ...clean, nutriscoreGrade: 'toString' })).toBeNull();
  });
});
