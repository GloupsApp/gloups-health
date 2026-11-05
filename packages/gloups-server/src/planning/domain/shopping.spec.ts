import { describe, expect, it } from 'bun:test';
import { linesToBuy } from './shopping';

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
