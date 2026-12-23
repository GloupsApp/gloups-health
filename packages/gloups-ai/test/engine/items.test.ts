import { describe, expect, it } from 'bun:test';
import { Array as Arr, String as Str } from 'effect';

import { itemReader } from '../../src/engine/items.ts';

/** Already inside the array. */
const inside = () => {
  const read = itemReader('items');
  read('{"items":[');
  return read;
};

describe('itemReader', () => {
  it('gives each item as soon as it is complete', () => {
    const read = itemReader('items');
    expect(read('{"title":"Poulet curry","items":[')).toEqual([]);
    expect(read('{"name":"Riz basmati","kcal":240}')).toEqual([{ name: 'Riz basmati', kcal: 240 }]);
    expect(read(',{"name":"Poulet","kcal":198}')).toEqual([{ name: 'Poulet', kcal: 198 }]);
  });

  it('gives the same items however the words are cut', () => {
    const answer = '{"title":"Croque","items":[{"name":"Pain {maison}, \\"doré\\\\"},{"name":"]","of":[{"a":1}]}],"more":[{"b":2}]}';
    const items = [{ name: 'Pain {maison}, "doré\\' }, { name: ']', of: [{ a: 1 }] }];
    for (const size of Arr.range(1, answer.length)) {
      const read = itemReader('items');
      const starts = Arr.filter(Arr.range(0, answer.length - 1), (at) => at % size === 0);
      expect(Arr.flatMap(starts, (at) => read(Str.slice(answer, at, at + size)))).toEqual(items);
    }
  });

  it('is not fooled by braces and escaped quotes inside a string', () => {
    expect(inside()('{"name":"Pain {maison"}')).toEqual([{ name: 'Pain {maison' }]);
    expect(inside()('{"name":"Croque \\"monsieur\\" }"}')).toEqual([{ name: 'Croque "monsieur" }' }]);
  });

  it('gives an item whole, with the objects it holds', () => {
    expect(inside()('{"name":"Salade","macros":{"fat":12}}')).toEqual([{ name: 'Salade', macros: { fat: 12 } }]);
  });

  it('leaves out what is not JSON, and reads on', () => {
    expect(inside()('{name:1},{"name":"Riz"}')).toEqual([{ name: 'Riz' }]);
  });

  it('stops at the end of the array', () => {
    const read = inside();
    read('{"name":"Pomme"}]');
    expect(read(',"extra":{"name":"pas un aliment"}}')).toEqual([]);
  });

  it('waits for its own array', () => {
    const read = itemReader('items');
    expect(read('{"title":"Un plat","steps":[{"name":"non"}],')).toEqual([]);
    expect(read('"items":[{"name":"Riz"}')).toEqual([{ name: 'Riz' }]);
  });
});
