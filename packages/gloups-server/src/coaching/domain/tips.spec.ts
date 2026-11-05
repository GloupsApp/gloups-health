import { describe, expect, it } from 'bun:test';
import type { TipAnswer } from '@gloups/contracts';
import { tipsWorthShowing, type TipLine } from './tips';

const line: TipLine = {
  id: 'a',
  quantity: 200,
  kcal: 400,
  proteinG: 20,
  alternatives: [{ name: 'Yaourt', kcal: 100, proteinG: 8 }],
};
const tip = (extra: object) =>
  ({ line: 1, text: 'Moins de riz', kind: 'resize', quantity: 100, name: '', ...extra }) as TipAnswer['tips'][number];

describe('tipsWorthShowing', () => {
  it('works out the figures itself, by the arithmetic that applies them', () => {
    expect(tipsWorthShowing([tip({})], [line], 2)).toEqual([
      {
        text: 'Moins de riz',
        action: { kind: 'resize', itemId: 'a', quantity: 100 },
        deltaKcal: -200,
        deltaProteinG: -10,
      },
    ]);
  });

  it('only ever proposes less when resizing', () => {
    expect(tipsWorthShowing([tip({ quantity: 300 })], [line], 2)).toEqual([]);
  });

  it('never proposes to empty a meal', () => {
    expect(tipsWorthShowing([tip({ kind: 'remove' })], [line], 1)).toEqual([]);
    expect(tipsWorthShowing([tip({ kind: 'remove' })], [line], 2)).toHaveLength(1);
  });

  it('swaps only for an alternative the line has', () => {
    expect(tipsWorthShowing([tip({ kind: 'swap', name: 'Vin' })], [line], 2)).toEqual([]);
    expect(tipsWorthShowing([tip({ kind: 'swap', name: 'Yaourt' })], [line], 2)[0]?.deltaKcal).toBe(-300);
  });

  it('keeps one proposal per line, and ignores a line that does not exist', () => {
    expect(tipsWorthShowing([tip({}), tip({ quantity: 50 }), tip({ line: 9 })], [line], 2)).toHaveLength(1);
  });

  it('leaves out what nobody would notice', () => {
    expect(tipsWorthShowing([tip({ quantity: 195 })], [line], 2)).toEqual([]);
  });
});
