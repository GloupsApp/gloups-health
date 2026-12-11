import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { IncrementalItemParser, streamItems } from './item-stream';

describe('IncrementalItemParser', () => {
  it('yields each item as soon as it is complete', () => {
    const parser = new IncrementalItemParser();

    expect(parser.push('{"title":"Poulet curry","items":[')).toEqual([]);
    expect(parser.push('{"name":"Riz basmati","kcal":240}')).toEqual([
      { name: 'Riz basmati', kcal: 240 },
    ]);
    expect(parser.push(',{"name":"Poulet","kcal":198}')).toEqual([{ name: 'Poulet', kcal: 198 }]);
  });

  it('waits for an object split across chunks', () => {
    const parser = new IncrementalItemParser();
    parser.push('{"items":[');

    expect(parser.push('{"name":"Sauce cur')).toEqual([]);
    expect(parser.push('ry","kcal":128}')).toEqual([{ name: 'Sauce curry', kcal: 128 }]);
  });

  it('is not fooled by braces inside a string', () => {
    const parser = new IncrementalItemParser();
    parser.push('{"items":[');

    expect(parser.push('{"name":"Pain {maison}","kcal":90}')).toEqual([
      { name: 'Pain {maison}', kcal: 90 },
    ]);
  });

  it('is not fooled by an escaped quote', () => {
    const parser = new IncrementalItemParser();
    parser.push('{"items":[');

    expect(parser.push('{"name":"Croque \\"monsieur\\"","kcal":400}')).toEqual([
      { name: 'Croque "monsieur"', kcal: 400 },
    ]);
  });

  it('handles nested objects inside an item', () => {
    const parser = new IncrementalItemParser();
    parser.push('{"items":[');

    expect(parser.push('{"name":"Salade","macros":{"fat":12}}')).toEqual([
      { name: 'Salade', macros: { fat: 12 } },
    ]);
  });

  it('stops at the end of the array and ignores what follows', () => {
    const parser = new IncrementalItemParser();
    parser.push('{"items":[');
    parser.push('{"name":"Pomme","kcal":80}]');

    expect(parser.push(',"uncertainty":0.1,"extra":{"name":"pas un item"}}')).toEqual([]);
  });

  it('returns nothing until the items key shows up', () => {
    const parser = new IncrementalItemParser();
    expect(parser.push('{"title":"Un plat","mealType":"dinner",')).toEqual([]);
    expect(parser.push('"items":[{"name":"Riz","kcal":240}')).toEqual([{ name: 'Riz', kcal: 240 }]);
  });

  it('starts over with a fresh parser when the answer does', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const found: unknown[] = [];
        const read = streamItems('items', (item) => Effect.sync(() => void found.push(item)));

        yield* read('{"items":[{"a":1},{"b":"unfinis');
        yield* read(null);
        yield* read('{"items":[{"c":3}]}');

        expect(found).toEqual([{ a: 1 }, { c: 3 }]);
      }),
    ));
});
