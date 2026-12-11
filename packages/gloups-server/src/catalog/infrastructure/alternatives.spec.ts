import { describe, expect, it } from 'bun:test';
import { Array as Arr } from 'effect';
import { pickAlternatives } from './openfoodfacts';

const shelf = (grade: string, name: string, code: string, brands?: string) => ({
  code,
  product_name_fr: name,
  brands,
  nutriscore_grade: grade,
  nutriments: { 'energy-kcal_100g': 400 },
});

describe('pickAlternatives', () => {
  it('keeps only what is rated better than the product in hand', () => {
    const found = pickAlternatives(
      [shelf('e', 'Pâte à tartiner classique', '1'), shelf('b', 'Purée de noisettes', '2')],
      'e',
    );

    expect(Arr.map(found, (one) => one.name)).toEqual(['Purée de noisettes']);
  });

  it('shows the same jar once, whatever its barcodes', () => {
    const found = pickAlternatives(
      [shelf('a', 'Purée de noisettes', '1'), shelf('a', 'Purée de noisettes', '2')],
      'e',
    );

    expect(found).toHaveLength(1);
  });

  it('counts one line per brand: three colas are one suggestion', () => {
    const found = pickAlternatives(
      [
        shelf('b', 'Coca-Cola sans sucres', '1', 'Coca-Cola'),
        shelf('b', 'Coca Cola sans sucre sans caféine', '2', 'Coca-Cola'),
        shelf('b', 'Coca Cola Zero Sugar', '3', 'Coca-Cola'),
        shelf('a', 'Eau pétillante', '4', 'Perrier'),
      ],
      'c',
    );

    expect(Arr.map(found, (one) => one.brand)).toEqual(['Perrier', 'Coca-Cola']);
  });

  it('puts the better grade first and keeps popularity within a grade', () => {
    const found = pickAlternatives(
      [shelf('c', 'Populaire moyen', '1'), shelf('a', 'Moins connu excellent', '2'), shelf('c', 'Autre moyen', '3')],
      'e',
    );

    expect(Arr.map(found, (one) => one.name)).toEqual([
      'Moins connu excellent',
      'Populaire moyen',
      'Autre moyen',
    ]);
  });

  it('has nothing to offer beside a product already at the top', () => {
    expect(pickAlternatives([shelf('b', 'Autre', '1')], 'a')).toEqual([]);
  });

  it('stops at three', () => {
    const many = Array.from({ length: 9 }, (_, index) => shelf('a', `Produit ${index}`, String(index)));
    expect(pickAlternatives(many, 'e')).toHaveLength(3);
  });
});
