/**
 * Scores the reading of a photo against weighed dishes, on the path a photo
 * takes in production, with nothing known of the person.
 *
 * Every run spends the free answers that people share for the day, so it is never
 * part of the CI suite. The README says what to set first. From this package:
 *
 *   bun eval/fetch-photos.ts                     (once)
 *   bun eval/run-photo-eval.ts [--runs 3] [--depth]
 *   bun eval/run-photo-eval.ts --scripted        (free, to try the script itself)
 *
 * Nutrition5k is a US cafeteria shot from above: the absolute error says little
 * about a French plate, the difference between two prompts says a lot.
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { MealReader } from '@gloups/domain/Ai/MealReader';
import { Array as Arr, Clock, Console, Effect, FileSystem, Number as Num, Option, Schema, Stream } from 'effect';
import { Command, Flag } from 'effect/cli';

import dataset from './photo-dataset.json';
import { photoOf } from './photos.ts';
import {
  eatenAt,
  line,
  mean,
  nobody,
  offBy,
  percent,
  portsOf,
  reasonOf,
  scoreOf,
  scriptedFlag,
  summary,
  usage,
  verdict,
} from './score.ts';

/**
 * What a phone's depth sensor would report for these photos. The dataset's
 * camera hangs 35.9 cm over the tray and one pixel covers 5.957e-3 cm², so the
 * 640-pixel frame is 49 cm wide at the plate.
 */
const OVERHEAD_DEPTH = { distanceCm: 35.9, frameWidthCm: 640 * Math.sqrt(5.957e-3) };

class PhotoMissing extends Schema.TaggedError<PhotoMissing, { readonly brand: unique symbol }>()('PhotoMissing', {
  message: Schema.String,
}) {}

/** Every photo, read before the first call. */
const readDishes = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.forEach(
    dataset.cases,
    (dish) =>
      photoOf(dish.id).pipe(
        Effect.flatMap((file) => fs.readFile(file)),
        Effect.mapBoth({
          onFailure: () => PhotoMissing.make({ message: `${dish.id} has no photo: run eval/fetch-photos.ts first` }),
          onSuccess: (image) => ({ ...dish, image }),
        }),
      ),
    { concurrency: 1 },
  );
});
type Dish = Effect.Success<typeof readDishes>[number];

/** The plate as read, and how long the first food and the whole of it took. */
const read = Effect.fnUntraced(function* (image: Uint8Array, { depth }: { readonly depth: boolean }) {
  const meals = yield* MealReader;
  const startedAt = yield* Clock.currentTimeMillis;
  const elapsed = Effect.map(Clock.currentTimeMillis, (now) => now - startedAt);
  const written = yield* meals
    .photo({
      ...nobody,
      eatenAt: eatenAt(12),
      image,
      mediaType: 'image/png',
      ...(depth ? { depth: OVERHEAD_DEPTH } : {}),
    })
    .pipe(
      Stream.mapEffect((one) => Effect.map(elapsed, (ms) => ({ ms, one }))),
      Stream.runCollect,
    );
  const firstFoodMs = Arr.findFirst(written, ({ one }) => one._tag === 'Part').pipe(
    Option.map(({ ms }) => ms),
    Option.getOrNull,
  );
  // An answer always ends with the whole of it, or fails.
  return yield* Arr.last(written).pipe(
    Option.flatMap(({ ms, one }) =>
      one._tag === 'Done' ? Option.some({ estimation: one.value, firstFoodMs, totalMs: ms }) : Option.none(),
    ),
    Effect.fromOption,
    Effect.orDie,
  );
});

const scoreDish = Effect.fnUntraced(function* (dish: Dish, options: { readonly depth: boolean }) {
  const { id, image, massG, ...truth } = dish;
  const answer = yield* read(image, options).pipe(Effect.catchTag('AiFailure', reasonOf));
  if (typeof answer === 'string') {
    yield* Console.log(verdict({ id, score: answer, truth }));
    return Option.none();
  }
  const { estimation, firstFoodMs, totalMs } = answer;
  const score = scoreOf(estimation, truth);
  // Every line counts toward the weight, doubtful ones too: the scale weighed the whole plate.
  const grams = Num.sumAll(Arr.map(estimation.items, (item) => item.grams));
  yield* Console.log(
    `${verdict({ id, score, truth })}  first ${firstFoodMs ?? '-'} ms  total ${totalMs} ms  mass ${Math.round(grams)} vs ${Math.round(massG)} g`,
  );
  return Option.some({
    ...score,
    firstFoodMs,
    massBias: (grams - massG) / massG,
    massError: offBy(grams, massG),
    totalMs,
  });
});

const median = (values: readonly number[]): number => Arr.sort(values, Num.Order)[Math.floor(values.length / 2)] ?? 0;

const evalCommand = Command.make(
  'run-photo-eval',
  {
    depth: Flag.Boolean('depth').pipe(
      Flag.withDefault(false),
      Flag.withDescription('Sends the distance and the width a depth sensor would measure'),
    ),
    runs: Flag.Int('runs').pipe(
      Flag.withSchema(Schema.Int.check(Schema.isGreaterThan(0))),
      Flag.withDefault(1),
      Flag.withDescription('How many times each photo is read'),
    ),
    scripted: scriptedFlag,
  },
  Effect.fnUntraced(function* (options) {
    const dishes = yield* readDishes;
    const asked = Arr.flatten(Arr.makeBy(options.runs, () => dishes));
    const result = yield* Effect.forEach(asked, (dish) => scoreDish(dish, options), { concurrency: 1 });
    const scores = Arr.getSomes(result);
    yield* summary(scores, asked.length);
    yield* line('mass MAPE', percent(mean(Arr.map(scores, ({ massError }) => massError))));
    yield* line('mass bias', percent(mean(Arr.map(scores, ({ massBias }) => massBias))));
    const firsts = Arr.flatMap(scores, ({ firstFoodMs }) => (firstFoodMs === null ? [] : [firstFoodMs]));
    yield* line('first food p50', `${median(firsts)} ms`);
    yield* line('total p50', `${median(Arr.map(scores, ({ totalMs }) => totalMs))} ms`);
    yield* usage(asked.length);
  }),
).pipe(Command.withDescription('Scores the reading of photos of weighed dishes.'), Command.provide(({ scripted }) => portsOf({ scripted })));

if (import.meta.main) {
  Command.run(evalCommand, { version: '1.0.0' }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain);
}
