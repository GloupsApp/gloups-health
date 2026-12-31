import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { learnedPortions, type PortionFix } from '../../src/rules/portions.ts';

const fix = (name: string, said: number, real: number, unit = 'g'): PortionFix => ({
  name,
  unit,
  saidQuantity: said,
  realQuantity: real,
});

describe('learnedPortions', () => {
  it('waits for a second correction before speaking for a food', () => {
    expect(learnedPortions([fix('Patate douce', 200, 150)])).toEqual([]);
    expect(learnedPortions([fix('Patate douce', 200, 150), fix('Patate douce', 180, 150)])).toHaveLength(1);
  });

  it('takes the middle of what was said, so one wild fix cannot move it', () => {
    const learned = learnedPortions([
      fix('Patate douce', 200, 150),
      fix('Patate douce', 180, 160),
      fix('Patate douce', 200, 900),
    ]);

    expect(learned[0]).toMatchObject({ name: 'Patate douce', quantity: 160, times: 3 });
    // The model says about a quarter more than she serves.
    expect(learned[0]?.drift).toBeCloseTo(1.25);
  });

  it('reads the same food under one heading whatever the case', () => {
    const learned = learnedPortions([fix('Feta', 40, 30), fix('feta', 40, 30)]);
    expect(learned).toHaveLength(1);
    expect(learned[0]?.times).toBe(2);
  });

  it('keeps the same food apart when it is counted in another unit', () => {
    const learned = learnedPortions([
      fix('Pain', 60, 30),
      fix('Pain', 60, 30),
      fix('Pain', 2, 1, 'tranche'),
      fix('Pain', 2, 1, 'tranche'),
    ]);

    expect(Arr.map(learned, (portion) => portion.unit).sort()).toEqual(['g', 'tranche']);
  });

  it('learns nothing about how much is served from a food taken out', () => {
    expect(learnedPortions([fix('Olives', 50, 0), fix('Olives', 40, 0)])).toEqual([]);
  });

  it('refuses to learn from a correction nobody could have meant', () => {
    // One piece put right to a hundred and fifty of them is a unit confusion,
    // not a portion.
    expect(learnedPortions([fix('Patate douce', 1, 150, 'pièce'), fix('Patate douce', 1, 150, 'pièce')])).toEqual([]);
    // Half and double are still somebody serving themselves differently.
    expect(learnedPortions([fix('Riz', 200, 100), fix('Riz', 200, 100)])).toHaveLength(1);
  });
});
