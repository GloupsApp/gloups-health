import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import type { MealType } from '../../src/rules/meal.ts';
import { mealTypeAt, placeInSlot } from '../../src/rules/slot.ts';

const PARIS = 'Europe/Paris';
const NEW_YORK = 'America/New_York';
/** The 10th of September in Paris, at UTC+2. */
const at = (hour: number, minute = 0, day = 10) => Date.UTC(2026, 8, day, hour - 2, minute);
const eaten = (mealType: MealType, ...instants: number[]) => Arr.map(instants, (eatenAt) => ({ mealType, eatenAt }));
const place = (mealType: MealType, loggedAt: number, recent = eaten('snack'), timeZone = PARIS) =>
  placeInSlot({ mealType, loggedAt, recent, timeZone });

describe('mealTypeAt', () => {
  it('reads the moment on the person’s clock, not the server’s', () => {
    const noon = Date.parse('2026-09-10T16:00:00Z');

    expect(mealTypeAt(noon, NEW_YORK)).toBe('lunch');
    expect(mealTypeAt(noon, PARIS)).toBe('dinner');
    expect(mealTypeAt(noon, 'Asia/Tokyo')).toBe('breakfast');
  });
});

describe('placeInSlot', () => {
  it('trusts the clock when it agrees with the moment', () => {
    expect(place('dinner', at(20, 30))).toBe(at(20, 30));
  });

  it('leaves a snack at the hour it was noted', () => {
    expect(place('snack', at(9))).toBe(at(9));
  });

  it('moves a breakfast noted at noon to a sensible hour', () => {
    expect(place('breakfast', at(12))).toBe(at(8, 30));
  });

  it('joins the meal of the same moment already noted that day, the first of them', () => {
    const recent = eaten('breakfast', at(9, 40), at(7, 50), at(7, 0, 9));
    expect(place('breakfast', at(12), recent)).toBe(at(7, 50));
  });

  it('does not join a meal noted for later that day, or one of another moment', () => {
    expect(place('dinner', at(20), eaten('dinner', at(21)))).toBe(at(20));
    expect(place('breakfast', at(12), eaten('lunch', at(11)))).toBe(at(8, 30));
  });

  it('prefers the hour this person keeps, given three meals to learn from', () => {
    const hours = [at(7, 0, 7), at(7, 15, 8), at(7, 30, 9)] as const;

    expect(place('breakfast', at(12), eaten('breakfast', ...hours))).toBe(at(7, 15));
    expect(place('breakfast', at(12), eaten('breakfast', hours[0], hours[1]))).toBe(at(8, 30));
  });

  it('learns from the latest thirty, whatever order they come in', () => {
    // One meal more or less than thirty, and the middle one is at seven.
    const latest = Array.from({ length: 15 }, (_, back) => at(7, 0, 9 - back));
    const earlier = Array.from({ length: 15 }, (_, back) => at(8, 0, -6 - back));
    const before = Array.from({ length: 40 }, (_, back) => at(6, 0, -21 - back));

    expect(place('breakfast', at(12), eaten('breakfast', ...before, ...earlier, ...latest))).toBe(at(8));
  });

  it('never moves a meal into the future', () => {
    expect(place('dinner', at(10))).toBe(at(10));
  });
});

describe('placeInSlot around a clock change', () => {
  it('keeps breakfast at 8:30 on the day the clocks go forward', () => {
    expect(place('breakfast', Date.parse('2026-03-29T10:00:00.000Z'))).toBe(Date.parse('2026-03-29T06:30:00.000Z'));
  });

  it('keeps breakfast at 8:30 on the day the clocks go back', () => {
    expect(place('breakfast', Date.parse('2026-10-25T11:00:00.000Z'))).toBe(Date.parse('2026-10-25T07:30:00.000Z'));
  });
});

describe('placeInSlot on another clock', () => {
  const noon = Date.parse('2026-09-10T16:00:00Z');

  it('places a late breakfast at half past eight on their clock', () => {
    expect(place('breakfast', noon, [], NEW_YORK)).toBe(Date.parse('2026-09-10T12:30:00.000Z'));
  });

  it('learns the hour they keep on their clock', () => {
    const before = Arr.map(['2026-09-07T11:00:00Z', '2026-09-08T11:00:00Z', '2026-09-09T11:00:00Z'], Date.parse);

    expect(place('breakfast', noon, eaten('breakfast', ...before), NEW_YORK)).toBe(
      Date.parse('2026-09-10T11:00:00.000Z'),
    );
  });

  it('keeps the half hour of a zone that has one', () => {
    const before = Arr.map(['2026-09-07T03:00:00Z', '2026-09-08T03:00:00Z', '2026-09-09T03:00:00Z'], Date.parse);

    expect(place('breakfast', Date.parse('2026-09-10T07:00:00Z'), eaten('breakfast', ...before), 'Asia/Kolkata')).toBe(
      Date.parse('2026-09-10T03:00:00.000Z'),
    );
  });

  it('starts the day at the person’s midnight', () => {
    // Eleven in the evening of the 9th in New York: another day's breakfast.
    const evening = Date.parse('2026-09-10T03:00:00Z');
    expect(place('breakfast', noon, eaten('breakfast', evening), NEW_YORK)).toBe(
      Date.parse('2026-09-10T12:30:00.000Z'),
    );
  });
});
