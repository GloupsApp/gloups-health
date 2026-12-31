import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { HungerNoted } from '../src/Day/NoteHunger.command.ts';
import { MealHistory } from '../src/Journal/MealHistory.query.ts';
import { addDays } from '../src/rules/calendar.ts';
import { asAlex, asSam, day, food, noon, rice, sam } from './Day.fixtures.ts';
import { eaten, noonOn, story } from './Journal.fixtures.ts';

const on = (date: string) => Day.ref(dayOf(sam, date));
const lunchOn = (date: string) => Story.given(on(date), ...eaten({ id: `m-${date}`, eatenAt: noonOn(date) }));

/** Every second day over four months, the latest first, with nothing at all in one of the months between. */
const dates = Arr.filter(
  Arr.makeBy(60, (index) => addDays('2026-12-21', -2 * index)),
  (date) => !Str.startsWith('2026-10')(date),
);

describe('MealHistory', () => {
  for (const take of [1, 7, 14, 60]) {
    it.effect(`pages ${take} days at a time across months, without a gap or a repeat`, () => {
      const pages = Arr.chunksOf(dates, take);
      return story(
        ...Arr.map(Arr.reverse(dates), lunchOn),
        // Days with no meal are in the book, and never on a page.
        Story.given(on('2026-10-10'), HungerNoted.make({ level: 'ok' })),
        Story.given(on('2026-12-20'), HungerNoted.make({ level: 'ok' })),
        asSam,
        ...Arr.map(pages, (page, index) => {
          const after = pages[index - 1]?.at(-1);
          return Story.query(
            MealHistory,
            { words: null },
            ({ cursor, entries }) => {
              expect(Arr.map(entries, ({ date }) => date)).toEqual(page);
              expect(cursor).toBe(index === pages.length - 1 ? null : page.at(-1));
            },
            after === undefined ? { take } : { take, after },
          );
        }),
      );
    });
  }

  it.effect('shows a fortnight of days when none is asked for, and never more than sixty', () => {
    const count = (expected: number) => ({ entries }: { readonly entries: readonly unknown[] }) => {
      expect(entries.length).toBe(expected);
    };
    const many = Arr.makeBy(70, (index) => addDays('2026-12-21', -index));
    return story(
      ...Arr.map(many, lunchOn),
      asSam,
      Story.query(MealHistory, { words: null }, count(14)),
      Story.query(MealHistory, { words: null }, count(60), { take: 500 }),
    );
  });

  it.effect('finds a meal by its name or by one of its foods, whatever the case and the accents', () => {
    const journal = [
      Story.given(
        day,
        ...eaten(
          { id: 'm-1', eatenAt: noon, title: 'Crème brûlée' },
          { id: 'm-2', eatenAt: noon + 60_000, title: 'Petit-déjeuner', foods: [rice, food({ name: 'Œufs au plat', kcal: 180 })] },
        ),
      ),
      Story.given(on('2026-11-30'), ...eaten({ id: 'm-3', eatenAt: noonOn('2026-11-30'), title: 'CREME de marrons' })),
      Story.given(on('2026-11-29'), ...eaten({ id: 'm-4', eatenAt: noonOn('2026-11-29'), title: 'Soup' })),
      asSam,
    ] as const;
    const finds = (words: string, ...ids: readonly string[]) =>
      Story.query(MealHistory, { words }, ({ entries }) => {
        expect(Arr.flatMap(entries, ({ meals }) => Arr.map(meals, ({ id }) => id))).toEqual(ids);
      });
    return story(
      ...journal,
      finds('creme', 'm-1', 'm-3'),
      finds('  CRÈME ', 'm-1', 'm-3'),
      finds('cre\u0300me', 'm-1', 'm-3'),
      finds('oeuf', 'm-2'),
      finds('ŒUFS', 'm-2'),
      finds('rice', 'm-2', 'm-1', 'm-3', 'm-4'),
      finds('brûlée', 'm-1'),
      finds('% _'),
      finds(' ', 'm-2', 'm-1', 'm-3', 'm-4'),
    );
  });

  it.effect('pages what a search found, past months where it found nothing', () =>
    story(
      ...Arr.map(['2026-12-21', '2026-12-20'], lunchOn),
      Story.given(on('2026-11-10'), ...eaten({ id: 'm-1', eatenAt: noonOn('2026-11-10'), title: 'Soup' })),
      Story.given(on('2025-03-02'), ...eaten({ id: 'm-2', eatenAt: noonOn('2025-03-02'), title: 'Onion soup' })),
      asSam,
      Story.query(
        MealHistory,
        { words: 'soup' },
        ({ cursor, entries }) => {
          expect([cursor, Arr.map(entries, ({ date }) => date)]).toEqual(['2026-11-10', ['2026-11-10']]);
        },
        { take: 1 },
      ),
      Story.query(
        MealHistory,
        { words: 'soup' },
        ({ cursor, entries }) => {
          expect([cursor, Arr.map(entries, ({ date }) => date)]).toEqual([null, ['2025-03-02']]);
        },
        { take: 1, after: '2026-11-10' },
      ),
    ),
  );

  it.effect('is the journal of whoever asks', () =>
    story(lunchOn('2026-12-21'), asAlex, Story.query(MealHistory, { words: null }, [])),
  );
});
