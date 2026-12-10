import { parse } from './schema';
import { estimationSchema, totalsFromEstimation, type Estimation } from './estimation';

const estimation: Estimation = {
  title: 'Poulet curry, riz basmati',
  mealType: 'dinner',
  items: [
    { name: 'Riz basmati', quantity: 180, unit: 'g', grams: 180, ciqualCode: null, hidden: false, kcal: 240, proteinG: 5, carbG: 52, fatG: 0.5, fiberG: 1.4, alcoholG: 0, alternatives: [], confidence: 0.7 },
    { name: 'Poulet grillé', quantity: 120, unit: 'g', grams: 120, ciqualCode: null, hidden: false, kcal: 198, proteinG: 36, carbG: 0, fatG: 4.5, fiberG: 0, alcoholG: 0, alternatives: [], confidence: 0.8 },
    { name: 'Sauce curry coco', quantity: 2, unit: 'c. à s.', grams: 0, ciqualCode: null, hidden: false, kcal: 128, proteinG: 1, carbG: 4, fatG: 12, fiberG: 0.6, alcoholG: 0, alternatives: [], confidence: 0.5 },
  ],
  uncertainty: 0.11,
  notFood: false,
  scale: '',
};

describe('totalsFromEstimation', () => {
  it('sums the items rather than trusting a separate total', () => {
    const totals = totalsFromEstimation(estimation);
    expect(totals.totalKcal).toBe(566);
    expect(totals.proteinG).toBe(42);
    expect(totals.carbG).toBe(56);
    expect(totals.fatG).toBe(17);
    expect(totals.fiberG).toBe(2);
  });

  it('derives the range from the uncertainty', () => {
    const totals = totalsFromEstimation(estimation);
    expect(totals.kcalLow).toBe(504);
    expect(totals.kcalHigh).toBe(628);
  });

  it('never lets the low bound go negative', () => {
    const totals = totalsFromEstimation({
      ...estimation,
      items: [{ ...estimation.items[0], kcal: 10 }],
      uncertainty: 0.6,
    });
    expect(totals.kcalLow).toBe(4);
  });
});

describe('totalsFromEstimation with a line nobody can name', () => {
  it('counts it at its estimate, so the day does not read lighter than it was eaten', () => {
    const withGlass: Estimation = {
      ...estimation,
      items: [
        ...estimation.items,
        { name: 'Jus de pomme', quantity: 250, unit: 'ml', grams: 255, ciqualCode: null, hidden: false, kcal: 125, proteinG: 0, carbG: 30, fatG: 0, fiberG: 0, alcoholG: 0, alternatives: [], confidence: 0.3 },
      ],
    };

    expect(totalsFromEstimation(withGlass).totalKcal).toBe(691);
    expect(totalsFromEstimation(withGlass).carbG).toBe(86);
  });
});

describe('estimationSchema', () => {
  it('rejects an empty item list', () => {
    expect(() => parse(estimationSchema, { ...estimation, items: [] })).toThrow();
  });

  it('rejects an uncertainty above the allowed range', () => {
    expect(() => parse(estimationSchema, { ...estimation, uncertainty: 0.9 })).toThrow();
  });
});

describe('totalsFromEstimation with alcohol', () => {
  it('sums the ethanol so the calories stop being unexplainable', () => {
    const beer = {
      title: 'Bière ambrée',
      mealType: 'snack' as const,
      items: [
        {
          name: 'Bière ambrée',
          quantity: 330,
          unit: 'ml',
          grams: 330,
          ciqualCode: null, hidden: false,
          kcal: 140,
          proteinG: 1.2,
          carbG: 10,
          fatG: 0,
          fiberG: 0,
          alcoholG: 14.5,
          alternatives: [],
          confidence: 0.8,
        },
      ],
      uncertainty: 0.1,
      notFood: false,
      scale: '',
    };

    const totals = totalsFromEstimation(beer);
    expect(totals.alcoholG).toBe(14.5);
    // 4 x 1.2 + 4 x 10 + 9 x 0 + 7 x 14.5 = 146, near enough the 140 declared.
    const fromMacros = 4 * totals.proteinG + 4 * totals.carbG + 9 * totals.fatG + 7 * totals.alcoholG;
    expect(Math.abs(fromMacros - totals.totalKcal)).toBeLessThan(10);
  });
});
