import * as InMemory from '@alchemy.run/domain/InMemory';
import { describe, expect, it } from '@effect/vitest';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { Account } from '../src/Account/Account.aggregate.ts';
import type { MealReader } from '../src/Ai/MealReader.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AskEstimate } from '../src/Day/AskEstimate.command.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { RestartReading } from '../src/Day/RestartReading.command.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { ReadingPlate, ReadingPlateLive } from '../src/Reading/ReadingPlate.policy.ts';
import { monday, noon, sam } from './Day.fixtures.ts';
import { besides, chickenItem, done, part, Plates, riceItem, scripted } from './Reading.fixtures.ts';

/*
 * What a story cannot show: a story waits for its policies, so a model that
 * says nothing would hold it for ever. Here time passes, and a run that dies is
 * delivered again, as the platform does it.
 */

/** The policy, given what it was given again each time it dies. */
const deliveredAgain = Layer.effect(
  ReadingPlate,
  ReadingPlate.pipe(
    Effect.map((handle) => (trigger: Parameters<typeof handle>[0]) =>
      handle(trigger).pipe(Effect.catchDefect(Effect.fail), Effect.retry({ times: 5 }), Effect.orDie),
    ),
  ),
).pipe(Layer.provide(ReadingPlateLive));

const kept = PhotoStore.toLayer(
  Effect.succeed({
    read: () => Effect.succeed(new Uint8Array([1])),
    remove: () => Effect.void,
    removeAll: () => Effect.void,
  }),
);

/** The model on the test's clock, with a reader that answers a photo this way. */
function reading(photo: MealReader['Service']['photo']) {
  const reader = scripted({ photo });
  const platform = Layer.unwrap(
    Effect.clockWith((clock) => Effect.sync(() => InMemory.make({ now: () => clock.currentTimeMillisUnsafe() }).layer)),
  );
  const layer = Plates.layer(Layer.merge(besides, deliveredAgain)).pipe(
    Layer.provide([reader.layer, kept, platform]),
    Layer.merge(RuntimeContext.phantom),
  );
  return { ...reader, layer };
}

const evidence = { _tag: 'Photo', key: 'sam/m-1/0.jpg', note: null, depth: null } as const;
const question = AskEstimate.make({
  day: monday,
  readingId: 'r-1',
  mealId: 'm-1',
  aim: { _tag: 'NewMeal', evidence },
  eatenAt: noon,
  language: 'en',
});

const asSam = Effect.provideService(CurrentPerson, { personId: sam });

/** What the day and the account show once everything asked for so far has been done. */
const shown = Effect.gen(function* () {
  yield* Effect.repeat(Effect.yieldNow, { times: 500 });
  const day = yield* (yield* Day).get(monday);
  const { analyses } = yield* (yield* Account).get(sam);
  return { meals: Arr.map(day.meals, ({ id }) => id), reading: day.reading, held: analyses.ids.length };
});
const shows = (expected: object) => Effect.map(shown, (now) => expect(now).toMatchObject(expected));

const ask = Effect.flatMap(AskingEstimate, (asking) => asking.send(question)).pipe(asSam);

describe('ReadingPlate, while the model says nothing', () => {
  /** A model that names a food, then thinks for ever, and how many of its calls were closed. */
  const silent = () => {
    const calls = { closed: 0 };
    const reader = reading(() =>
      Stream.concat(Stream.succeed(part(riceItem)), Stream.never).pipe(
        Stream.ensuring(
          Effect.sync(() => {
            calls.closed += 1;
          }),
        ),
      ),
    );
    return { ...reader, calls };
  };

  it.effect('gives up at the deadline, hangs up, and gives the analysis back', () => {
    const { calls, layer, photos } = silent();
    return Effect.gen(function* () {
      yield* ask;
      yield* shown;
      yield* TestClock.adjust('299 seconds');
      yield* shows({
        reading: [{ attempt: 1, foods: [{ name: 'Rice' }], failed: null }],
        held: 1,
      });
      expect(calls.closed).toBe(0);

      yield* TestClock.adjust('1 second');
      yield* shows({ meals: [], reading: [{ failed: 'unavailable' }], held: 0 });
      yield* TestClock.adjust('1 second');
      yield* shown;
      expect(calls.closed).toBe(1);
      expect(photos).toHaveLength(1);
    }).pipe(Effect.provide(layer));
  });

  it.effect('hangs up within a second once the meal is removed', () => {
    const { calls, layer } = silent();
    return Effect.gen(function* () {
      const days = yield* Day;
      yield* ask;
      yield* shown;
      yield* days.send(RemoveMeal.make({ day: monday, mealId: 'm-1' })).pipe(asSam);
      yield* TestClock.adjust('1 second');
      yield* shows({ meals: [], reading: [] });
      expect(calls.closed).toBe(1);
    }).pipe(Effect.provide(layer));
  });

  it.effect('leaves the reading to a run begun after it', () => {
    const { calls, layer } = silent();
    return Effect.gen(function* () {
      const days = yield* Day;
      yield* ask;
      yield* shown;
      yield* days.send(RestartReading.make({ day: monday, readingId: 'r-1', attempt: 2 }));
      yield* TestClock.adjust('1 second');
      yield* shows({ reading: [{ attempt: 2, foods: [], failed: null }], held: 1 });
      expect(calls.closed).toBe(1);
    }).pipe(Effect.provide(layer));
  });
});

describe('ReadingPlate, when a run dies', () => {
  const dies = Stream.concat(Stream.succeed(part(chickenItem)), Stream.die(new Error('the host went away')));

  it.effect('reads the plate again, and keeps nothing of what the first run saw', () => {
    const answers = [dies, Stream.fromIterable([part(riceItem), done({ items: [riceItem] })])];
    const { layer, photos } = reading(() => answers.shift() ?? Stream.never);
    return Effect.gen(function* () {
      const days = yield* Day;
      yield* ask;
      yield* shows({ meals: ['m-1'], reading: [], held: 1 });
      const day = yield* days.get(monday);
      expect(day.meals).toMatchObject([{ items: [{ name: 'Rice' }] }]);
      expect(photos).toHaveLength(2);
    }).pipe(Effect.provide(layer));
  });

  it.effect('shows only the foods of the run that goes on', () => {
    const answers = [dies, Stream.concat(Stream.succeed(part(riceItem)), Stream.never)];
    const { layer } = reading(() => answers.shift() ?? Stream.never);
    return Effect.gen(function* () {
      yield* ask;
      yield* shows({ reading: [{ attempt: 2, foods: [{ name: 'Rice' }] }] });
    }).pipe(Effect.provide(layer));
  });

  it.effect('asks the model twice at most, then gives the analysis back', () => {
    const { layer, photos } = reading(() => dies);
    return Effect.gen(function* () {
      yield* ask;
      yield* shows({ meals: [], reading: [{ attempt: 2, failed: 'unavailable' }], held: 0 });
      expect(photos).toHaveLength(2);
    }).pipe(Effect.provide(layer));
  });
});
