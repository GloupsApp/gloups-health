/**
 * Scores the prompt for a typed meal against the reference dataset, on the
 * path a meal takes in production, with nothing known of the person.
 *
 * Every run spends the free answers that people share for the day, so it is never
 * part of the CI suite. The README says what to set first. From this package:
 *
 *   bun eval/run-eval.ts
 *   bun eval/run-eval.ts --scripted     (free, to try the script itself)
 *
 * The headline number is the mean absolute percentage error on calories: it
 * must stay under 20 percent.
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { MealReader } from '@gloups/domain/Ai/MealReader';
import { Array as Arr, Console, Effect } from 'effect';
import { Command } from 'effect/cli';

import dataset from './dataset.json';
import { eatenAt, nobody, portsOf, reasonOf, scoreOf, scriptedFlag, summary, usage, verdict } from './score.ts';

const evaluate = Effect.gen(function* () {
  const meals = yield* MealReader;
  return yield* Effect.forEach(
    dataset.cases,
    ({ hour, id, text, ...truth }) =>
      meals.text({ ...nobody, eatenAt: eatenAt(hour), text }).pipe(
        Effect.map(({ estimation }) => scoreOf(estimation, truth)),
        Effect.catch(reasonOf),
        Effect.tap((score) => Console.log(verdict({ id, score, truth }))),
      ),
    { concurrency: 1 },
  );
});

export const evalCommand = Command.make('run-eval', { scripted: scriptedFlag }, () =>
  Effect.gen(function* () {
    const scores = yield* evaluate;
    yield* summary(Arr.filter(scores, (score) => typeof score !== 'string'), scores.length);
    yield* usage(scores.length);
  }),
).pipe(Command.withDescription('Scores the estimates of typed meals.'), Command.provide(portsOf));

if (import.meta.main) {
  Command.run(evalCommand, { version: '1.0.0' }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain);
}
