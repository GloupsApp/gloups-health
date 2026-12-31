import { describe, expect, it } from 'bun:test';
import { Array as Arr, Record as Rec } from 'effect';

import { ciqualTable } from '../scripts/build-ciqual.ts';

const food = (...[code, name]: [code: number, name: string]) =>
  `<ALIM><alim_code> ${code} </alim_code><alim_nom_fr> ${name} </alim_nom_fr><alim_nom_eng> ${name} (en) </alim_nom_eng></ALIM>`;
const contents = (...[code, figures]: [code: number, figures: Record<string, string>]) =>
  Arr.join(
    Arr.map(
      Rec.toEntries(figures),
      ([constituent, value]) =>
        `<COMPO><alim_code> ${code} </alim_code><const_code> ${constituent} </const_code><teneur> ${value} </teneur></COMPO>`,
    ),
    '',
  );

describe('the food table', () => {
  it('keeps the foods it can name and count, by code, whatever way their energy is given', () => {
    const table = ciqualTable({
      foods: Arr.join(
        [food(30, 'Jones'), food(20, 'Pastis'), food(10, 'Miel'), food(40, 'Inconnu'), food(50, '')],
        '',
      ),
      compositions: Arr.join(
        [
          contents(10, { 25000: '&lt; 0,5', 31000: '81,1', 40000: 'traces', 34100: '-' }),
          contents(20, { 328: '273,6', 333: '290', 31000: '2,86', 60000: '37,5' }),
          contents(30, { 328: '-', 333: '101' }),
          contents(40, { 328: '-', 10000: '12' }),
          contents(50, { 328: '99' }),
        ],
        '',
      ),
    });
    const none = { proteinG: 0, carbG: 0, fatG: 0, fiberG: 0, alcoholG: 0 };
    expect(table).toEqual([
      { ...none, code: 10, name: 'Miel', nameEn: 'Miel (en)', kcal: 324, carbG: 81.1 },
      { ...none, code: 20, name: 'Pastis', nameEn: 'Pastis (en)', kcal: 274, carbG: 2.86, alcoholG: 37.5 },
      { ...none, code: 30, name: 'Jones', nameEn: 'Jones (en)', kcal: 101 },
    ]);
  });
});
