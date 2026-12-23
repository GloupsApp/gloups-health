import { describe, expect, it } from '@effect/vitest';

import { linesToBuy } from '../../src/rules/shopping.ts';

const line = (name: string) => ({ name, quantity: null, alternative: null });

describe('linesToBuy', () => {
  it('leaves out what is already waiting, whatever its case', () => {
    expect(linesToBuy([line('Cabillaud'), line('Citron')], ['cabillaud'], [])).toEqual([line('Citron')]);
  });

  it('leaves out what is always at home', () => {
    expect(linesToBuy([line('Sel'), line('Citron')], [], ['sel'])).toEqual([line('Citron')]);
  });

  it('keeps everything when nothing is waiting', () => {
    const lines = [line('Riz'), line('Poireaux')];

    expect(linesToBuy(lines, [], [])).toEqual(lines);
  });
});

describe('linesToBuy in English', () => {
  it('leaves out what is already waiting, whatever its case', () => {
    expect(linesToBuy([line('Cod fillets'), line('Lemon')], ['cod fillets'], [])).toEqual([line('Lemon')]);
  });

  it('leaves out what is always at home, accents and case aside', () => {
    const lines = [line('Basmati rice'), line('Extra virgin olive oil'), line('Crème fraîche'), line('Leeks')];

    expect(linesToBuy(lines, [], ['rice', 'olive oil', 'creme fraiche'])).toEqual([line('Leeks')]);
  });
});
