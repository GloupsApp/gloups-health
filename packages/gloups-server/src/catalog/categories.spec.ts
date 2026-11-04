import { describe, expect, it } from 'bun:test';
import { shelvesOf } from './openfoodfacts';

describe('shelvesOf', () => {
  it('lists the shelves narrowest first', () => {
    expect(shelvesOf(['en:breakfasts', 'en:spreads', 'en:confectionary-based-spreads'])).toEqual([
      'en:confectionary-based-spreads',
      'en:spreads',
      'en:breakfasts',
    ]);
  });

  it('skips a tag Open Food Facts never translated', () => {
    expect(shelvesOf(['en:spreads', 'en:sweet-spreads', 'en:Pâtes à tartiner'])).toEqual([
      'en:sweet-spreads',
      'en:spreads',
    ]);
  });

  it('has nothing to say about a product with no category', () => {
    expect(shelvesOf([])).toEqual([]);
    expect(shelvesOf(undefined)).toEqual([]);
  });
});
