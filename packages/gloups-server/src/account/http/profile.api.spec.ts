import { afterEach, expect, it, setSystemTime } from 'bun:test';
import { Array as Arr, DateTime, Effect, Schema } from 'effect';

afterEach(() => {
  setSystemTime();
});

// The query has it loaded again, whoever loaded it before.
const again: string = './profile.api?in-1970';

it('takes every adult, though Cloudflare says it is 1970 while the server loads', () =>
  Effect.gen(function* () {
    setSystemTime(0);
    const { Profile }: typeof import('./profile.api') = yield* Effect.promise(() => import(again));
    setSystemTime();
    const year = DateTime.getPartUtc(DateTime.nowUnsafe(), 'year');
    const takes = Schema.is(Profile.fields.birthYear);
    const years = [1919, 1920, 1990, year - 18, year - 17];
    expect(Arr.map(years, (one) => takes(one))).toEqual([false, true, true, true, false]);
  }).pipe(Effect.runPromise));
