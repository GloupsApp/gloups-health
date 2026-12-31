import { describe, expect, it } from '@effect/vitest';

import type { Tip } from '../src/Ai/TipAnswer.ts';
import { tipsWorthShowing } from '../src/Library/tips.ts';
import type { Line } from '../src/rules/meal.ts';
import { food, other, portion } from './Day.fixtures.ts';

const rice: Line = {
  id: 'a',
  ...food({ name: 'Rice', kcal: 400 }),
  portion: { ...portion({ kcal: 400, quantity: 200 }), proteinG: 20 },
  alternatives: [{ ...other({ name: 'Yogurt', kcal: 100 }), proteinG: 8 }],
};
const tip = (fields: Partial<Tip>): Tip => ({
  line: 1,
  text: 'Less rice.',
  kind: 'resize',
  quantity: 100,
  name: '',
  ...fields,
});
const shown = (proposed: readonly Tip[], lineCount = 2) => tipsWorthShowing({ proposed, lines: [rice], lineCount });

describe('tips worth showing', () => {
  it('carry figures worked out here, by the arithmetic that applies them', () => {
    expect(shown([tip({})])).toEqual([
      {
        text: 'Less rice.',
        action: { kind: 'resize', itemId: 'a', quantity: 100 },
        deltaKcal: -200,
        deltaProteinG: -10,
      },
    ]);
  });

  it.each([200, 300, 0])('never resize 200 g to %d', (quantity) => {
    expect(shown([tip({ quantity })])).toEqual([]);
  });

  it('never empty a meal', () => {
    const remove = tip({ kind: 'remove', quantity: 0 });
    expect(shown([remove], 1)).toEqual([]);
    expect(shown([remove])).toEqual([
      { text: 'Less rice.', action: { kind: 'remove', itemId: 'a' }, deltaKcal: -400, deltaProteinG: -20 },
    ]);
  });

  it('swap only for something the line can be', () => {
    const swap = (name: string) => tip({ kind: 'swap', quantity: 0, name });
    expect(shown([swap('Wine')])).toEqual([]);
    expect(shown([swap('Yogurt')])).toEqual([
      {
        text: 'Less rice.',
        action: { kind: 'swap', itemId: 'a', name: 'Yogurt' },
        deltaKcal: -300,
        deltaProteinG: -12,
      },
    ]);
  });

  it('are one a line, the first that can be done, and none for a line that does not exist', () => {
    const tips = shown([tip({ quantity: 300 }), tip({}), tip({ quantity: 50 }), tip({ line: 9 })]);
    expect(tips).toMatchObject([{ action: { quantity: 100 } }]);
  });

  it('leave out what nobody would notice, unless the protein moves', () => {
    const milk = other({ name: 'Milk', kcal: 380 });
    const swap = [tip({ kind: 'swap', name: 'Milk' })];
    const towards = (proteinG: number) =>
      tipsWorthShowing({
        proposed: swap,
        lines: [{ ...rice, alternatives: [{ ...milk, proteinG }] }],
        lineCount: 1,
      });
    expect(shown([tip({ quantity: 195 })])).toEqual([]);
    expect(towards(24.9)).toEqual([]);
    expect(towards(25)).toMatchObject([{ deltaKcal: -20, deltaProteinG: 5 }]);
  });
});
