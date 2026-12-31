import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { groupProducts, sameProduct, tokensOf, type Entry } from '../../src/rules/grouping.ts';

function entry(name: string, extra: Partial<Entry> = {}): Entry {
  return {
    barcode: name,
    name,
    brand: 'Monster',
    kcal: 37,
    sugars: 8.6,
    salt: null,
    grade: null,
    nova: null,
    servingG: null,
    packageG: null,
    imageUrl: null,
    scans: 1,
    ...extra,
  };
}

describe('tokensOf', () => {
  it('drops the box, the size and the brand', () => {
    expect(tokensOf('BTE 50CL MONSTER MANGO LOC', 'Monster')).toEqual(['mango', 'loc']);
  });
});

describe('sameProduct', () => {
  it('reads a retail label cut mid-word as the drink it names', () => {
    expect(sameProduct(entry('BTE 50CL MONSTER MANGO LOC'), entry('Juiced monster mango loco'))).toBe(true);
  });

  it('keeps two flavours apart, however close their figures', () => {
    expect(sameProduct(entry('Monster Ultra Red'), entry('Monster Ultra Violet'))).toBe(false);
    expect(sameProduct(entry('Juiced Monster Mango Loco'), entry('Juiced Monster Bad Apple'))).toBe(false);
  });

  it('keeps two sizes apart, which the barcode rules already do', () => {
    expect(
      sameProduct(entry('Monster Mango Loco 33cl'), entry('Monster Mango Loco 50cl')),
    ).toBe(false);
  });

  it('refuses a food whose energy is nowhere near', () => {
    expect(
      sameProduct(entry('Monster Mango Loco'), entry('Monster Mango Loco sirop', { kcal: 260 })),
    ).toBe(false);
  });

  it('groups a jar named after its own brand', () => {
    expect(
      sameProduct(
        entry('Nutella', { brand: 'Nutella', kcal: 539 }),
        entry('nutella', { brand: 'Nutella', kcal: 539 }),
      ),
    ).toBe(true);
  });

  it('ignores how the house spells itself', () => {
    expect(
      sameProduct(
        entry('Coca cola zero', { brand: 'Coca-Cola', kcal: 0.2 }),
        entry('Coca cola zero', { brand: 'Coca Cola', kcal: 0.2 }),
      ),
    ).toBe(true);
  });

  it('takes a flavour added to a one-word name for another drink', () => {
    expect(
      sameProduct(
        entry('Coca cola zero', { brand: 'Coca-Cola', kcal: 0.2 }),
        entry('Coca cola cherry zero', { brand: 'Coca-Cola', kcal: 0.2 }),
      ),
    ).toBe(false);
  });

  it('reads "sans sucre" as the same drink, not another one', () => {
    expect(
      sameProduct(
        entry('Coca cola zero', { brand: 'Coca-Cola', kcal: 0.2 }),
        entry('Coca cola zero sucre', { brand: 'Coca-Cola', kcal: 0.2 }),
      ),
    ).toBe(true);
  });

  it('sees past the plastic the bottle is made of', () => {
    expect(
      sameProduct(
        entry('PET 50CL COCA COLA ZERO', { brand: 'Coca-Cola', kcal: 0.2 }),
        entry('coca cola zero', { brand: 'Coca-Cola®', kcal: 0.2 }),
      ),
    ).toBe(true);
  });

  it('never merges across brands', () => {
    expect(
      sameProduct(entry('Mango Loco'), entry('Mango Loco', { brand: 'Carrefour' })),
    ).toBe(false);
  });
});

describe('groupProducts', () => {
  const rows = [
    entry('Juiced Monster Mango', { barcode: '15756596', imageUrl: 'a', scans: 1 }),
    entry('BTE 50CL MONSTER MANGO LOC', {
      barcode: '5060517889852',
      grade: 'e',
      nova: 4,
      salt: 0.3,
      servingG: 500,
      packageG: 500,
      imageUrl: 'b',
      scans: 61,
    }),
    entry('Juiced monster mango loco energy + juice', { barcode: '5060639127078', imageUrl: 'c' }),
  ];

  it('turns the three fiches of one drink into one line', () => {
    expect(groupProducts(rows)).toHaveLength(1);
  });

  it('shows the name a person would recognise, not the retail label', () => {
    expect(groupProducts(rows)[0]?.name).toBe('Juiced Monster Mango');
  });

  it('borrows what the kept fiche lacks from the fullest of the group', () => {
    const kept = groupProducts(rows)[0]!;
    expect(kept.grade).toBe('e');
    expect(kept.nova).toBe(4);
    expect(kept.servingG).toBe(500);
    // The barcode stays the one whose figures are shown.
    expect(kept.barcode).toBe('15756596');
  });

  it('counts the whole group as its audience', () => {
    expect(groupProducts(rows)[0]?.scans).toBe(63);
  });

  it('never chains two flavours through a wordy fiche', () => {
    const chained = groupProducts([
      entry('Juiced Monster Mango', { barcode: 'a' }),
      entry('Juiced monster mango loco energy + juice', { barcode: 'b' }),
      entry('Juiced Monster - Ripper', { barcode: 'c' }),
    ]);

    expect(chained).toHaveLength(2);
    expect(Arr.map(chained, (row) => row.name).sort()).toEqual([
      'Juiced Monster - Ripper',
      'Juiced Monster Mango',
    ]);
  });

  it('leaves a lonely product alone', () => {
    expect(groupProducts([entry('Monster Ultra Violet')])).toHaveLength(1);
  });
});
