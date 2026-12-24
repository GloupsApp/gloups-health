import { AskEstimate } from '@gloups/domain/Day/AskEstimate.command';
import { type DayState, emptyDay } from '@gloups/domain/Day/Day.state';
import { EatPlanned } from '@gloups/domain/Day/EatPlanned.command';
import { newMeal } from '@gloups/domain/Day/Meal';
import { MoveMeal } from '@gloups/domain/Day/MoveMeal.command';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { planOf } from '@gloups/domain/rules/planned';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import type { Entry } from '../src/Outbox.ts';
import { shownBody, shownDay } from '../src/overlay.ts';
import type { Draft } from '../src/Write.ts';
import { draftOf, tags } from './drafts.ts';
import { type Held, hold, lunch, onServer } from './held.ts';
import { asked, logged, monday, noon, photographed, sam, tuesday } from './fixtures.ts';
import { Server } from './phone.ts';

const entryOf = (draft: Draft, committed: Entry['committed'] = null): Entry => ({
  commandId: 'c-1',
  at: noon,
  draft,
  uploaded: false,
  sent: true,
  tries: 0,
  waitsUntil: null,
  committed,
});

/** Both days and the body with this entry over them, from sheets that stand there. */
const shownOver = (from: Held, entry: Entry, cursor = 0): Held => {
  const sheet = <State>(state: State) => Option.some({ state: Option.some(state), cursor });
  const entries = [entry];
  return {
    monday: shownDay({ day: monday, sheet: sheet(from.monday), entries }),
    tuesday: shownDay({ day: tuesday, sheet: sheet(from.tuesday), entries }),
    body: shownBody({ person: sam, sheet: sheet(from.body), entries }),
  };
};

/** Sends a draft for real. */
const send = Effect.fnUntraced(function* ({ write }: Draft) {
  const api = yield* GloupsApi.Client;
  const { _tag, ...input } = write;
  const call = api[_tag] as (
    input: object,
    options: { readonly commandId: string },
  ) => Effect.Effect<{ readonly commits: NonNullable<Entry['committed']> }, { readonly _tag: string }>;
  return yield* call(input, { commandId: 'c-1' });
});

const choices = Arr.range(0, 5);

describe.each(tags)('%s, waiting', (tag) => {
  it.effect.each(choices)('shows what the server will answer, before and after it does (choice %i)', (choice) =>
    Effect.gen(function* () {
      yield* hold;
      const before = yield* onServer;
      const draft = draftOf[tag]({ day: monday, state: before.monday, body: before.body, fresh: 'n-1', choice });
      // Nothing to do it to, for some choices of some writes.
      if (draft === null) return;

      const { commits } = yield* send(draft);
      const after = yield* onServer;
      const committed = Arr.map(commits, ({ stream, version }) => ({ stream, version }));

      // Waiting, over what was there.
      expect(shownOver(before, entryOf(draft))).toEqual(after);
      // Taken by the server, whose answer was lost: nothing counts twice.
      expect(shownOver(after, entryOf(draft))).toEqual(after);
      // Landed, before the sheets have it, then once they do.
      expect(shownOver(before, entryOf(draft, committed))).toEqual(after);
      expect(shownOver(after, entryOf(draft, committed), 1_000)).toEqual(after);
    }).pipe(Effect.provide(Server)),
  );
});

it.effect('each write above was made at least once', () =>
  Effect.gen(function* () {
    yield* hold;
    const { body, monday: state } = yield* onServer;
    const never = Arr.filter(tags, (tag) =>
      Arr.every(choices, (choice) => draftOf[tag]({ day: monday, state, body, fresh: 'n-1', choice }) === null),
    );
    expect(never).toEqual([]);
  }).pipe(Effect.provide(Server)),
);

it('every write of the Api can wait, but those that need an answer or name nothing', () => {
  const online = Arr.difference(
    Arr.map(GloupsApi.commands, ({ tag }): string => tag),
    tags,
  );
  const toQueue = [
    'AddShoppingItem',
    'CheckShoppingItem',
    'RemoveShoppingItem',
    'ClearShopping',
    'SetPantry',
    'StockUp',
    'PinFavorite',
    'RetouchFavorite',
    'UnpinFavorite',
    'UseFavorite',
  ];
  expect(online).toEqual([
    'GiveHealthConsent',
    'SetKitchen',
    'SaveProfile',
    'AcknowledgeReview',
    'UndoReview',
    // The shopping and the favourites have no drafts yet: these ten leave this list with them.
    ...toQueue,
    'AskKitchen',
    'CancelRun',
    'ConfirmBatch',
    'CallOffBatch',
    'StartOver',
    'AskCoach',
    'CancelTurn',
    'ClearThread',
    'NotePlate',
    'EraseAccount',
  ]);
});

describe('the day shown', () => {
  it('is empty before anyone answers, with what waits on it', () => {
    const none = { day: monday, sheet: Option.none() };
    expect(shownDay({ ...none, entries: [] })).toMatchObject({ meals: [], reading: [], plans: [] });
    expect(shownDay({ ...none, entries: [entryOf({ write: logged({ mealId: 'm-1' }) })] }).meals).toHaveLength(1);
  });

  it('leaves a meal that arrived as it is there now', () => {
    const meal = newMeal({ ...lunch, id: 'm-1' });
    const write = MoveMeal.make({ from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon, mealType: 'dinner' });
    // Moved, its answer lost, then named again from another phone.
    const state = { ...emptyDay, meals: [{ ...meal, title: 'Leftovers' }] };
    const sheet = Option.some({ cursor: 9, state: Option.some(state) });
    expect(shownDay({ day: tuesday, sheet, entries: [entryOf({ write, meal })] })).toEqual(state);
  });

  it('does not show what the server would refuse', () => {
    const day = (entries: readonly Entry[]): DayState => shownDay({ day: monday, sheet: Option.none(), entries });
    const meal = newMeal({ ...lunch, id: 'gone' });
    const refused: readonly Draft[] = [
      { write: MoveMeal.make({ from: monday, to: monday, mealId: 'gone', eatenAt: noon, mealType: 'snack' }), meal },
      {
        write: EatPlanned.make({ from: monday, to: monday, mealType: 'snack', mealId: 'm-9', eatenAt: noon }),
        plan: { ...planOf({ title: 'Lentils', totalKcal: 500 }), mealType: 'snack' },
      },
      { write: asked({ mealId: 'gone', aim: { _tag: 'Correction', text: 'no rice' } }) },
    ];
    for (const draft of refused) expect(day([entryOf(draft)])).toEqual(day([]));
  });

  it('shows a photo that failed being read again from another', () => {
    const again = AskEstimate.make({ ...photographed('p-1'), readingId: 'r-2' });
    const day = shownDay({
      day: monday,
      sheet: Option.none(),
      entries: [entryOf({ write: photographed('p-1') }), { ...entryOf({ write: again }), commandId: 'c-2' }],
    });
    // The first is still being read: it is one meal, and one analysis.
    expect(day.reading).toMatchObject([{ id: 'r-p-1' }]);
  });
});
