import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Schema from 'effect/Schema';

import { type DaySummary, HungerLevel } from '../src/rules/day.ts';
import { type Meal, MealType } from '../src/rules/meal.ts';
import { type GeneratedDay, generatedDays } from '../test/rules/golden/generated-days.ts';
import { shown } from '../test/rules/golden/shown.ts';

/**
 * Writes `days.json`: what the server before the rebuild showed for the two
 * hundred generated days. It runs that server's own functions, from a checkout
 * of 56d77f2 with its contracts built:
 *
 *     bun scripts/capture-days.ts /path/to/that/checkout
 */

type Old<Name extends string> = Record<Name, (...input: readonly unknown[]) => never>;

const date = (at: number | string) => DateTime.toDateUtc(DateTime.makeUnsafe(at));

const capture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checkout = process.argv[2];
  if (checkout === undefined) return yield* Effect.die('Give the path of a checkout from before the rebuild.');
  const load = <Name extends string>(file: string) =>
    Effect.promise((): Promise<Old<Name>> => import(path.resolve(checkout, 'packages', file)));

  const contracts = yield* load<'dayKey' | 'dayWindow' | 'totalsFromEstimation'>('gloups-contracts/dist/index.js');
  const { daySummary } = yield* load<'daySummary'>('gloups-server/src/logging/domain/day.ts');
  const past = yield* load<'weightAt' | 'adjustAt'>('gloups-server/src/shared/domain/body-history.ts');

  const oldMeal = (meal: Meal) => {
    const items = Arr.map(meal.items, ({ portion, ...line }) => ({ ...line, ...portion }));
    const totals: object = contracts.totalsFromEstimation({ items, uncertainty: meal.spread });
    return { ...meal, ...totals, items, eatenAt: date(meal.eatenAt), status: 'analyzed' };
  };

  /** What `Days.getDay` did around the function, to the letter. */
  const old = ({ date: asked, day, body, now }: GeneratedDay): DaySummary => {
    const { profile } = body;
    const timeZone = profile?.timeZone ?? 'Europe/Paris';
    const today = asked === contracts.dayKey(date(now), timeZone);
    const { end } = contracts.dayWindow(asked, timeZone) as { end: Date };

    let adjust = body.adjustKcal;
    let weightKg = profile?.weightKg ?? 0;
    if (!today && profile !== null && end < date(now)) {
      const adjustments = Arr.map(body.reviews, (one) => ({
        createdAt: date(one.at),
        deltaKcal: one.deltaKcal,
        undoneAt: one.undoneAt === null ? null : date(one.undoneAt),
      }));
      const weights = Arr.map(
        [...body.weighIns].sort((left, right) => left.at - right.at),
        (one) => ({ measuredAt: date(one.at), kg: one.kg }),
      );
      adjust = past.adjustAt(adjustments, end, body.adjustKcal);
      weightKg = past.weightAt(weights, end) ?? weightKg;
    }
    const [pending] = Arr.filter(body.reviews, (one) => !one.acknowledged && one.undoneAt === null).sort(
      (left, right) => right.at - left.at,
    );

    return daySummary({
      date: asked,
      today,
      profile: profile ?? undefined,
      timeZone,
      weightKg,
      adjust,
      record: {
        readings: Arr.map(body.activity, (one) => ({ ...one, date: date(`${one.date}T00:00:00.000Z`) })),
        meals: Arr.map(
          [...day.meals].sort((left, right) => left.eatenAt - right.eatenAt),
          oldMeal,
        ),
        hunger: day.hunger === null ? undefined : HungerLevel.literals.indexOf(day.hunger),
        fasted: day.fasted,
        planned: [...day.plans].sort(
          (left, right) => MealType.literals.indexOf(left.mealType) - MealType.literals.indexOf(right.mealType),
        ),
      },
      adjustment: today && pending !== undefined ? verdictOf(pending) : null,
      now: date(now),
    });
  };

  const days = Arr.map(generatedDays, (one) => shown(old(one)));
  const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
  const lines = yield* Effect.forEach(days, (one) => encode(one), { concurrency: 1 });
  yield* fs.writeFileString(
    path.join(import.meta.dirname, '../test/rules/golden/days.json'),
    `[\n${Arr.join(lines, ',\n')}\n]\n`,
  );
});

function verdictOf({ at: _at, acknowledged: _seen, undoneAt: _undone, ...verdict }: GeneratedDay['body']['reviews'][number]) {
  return verdict;
}

NodeRuntime.runMain(capture.pipe(Effect.provide(NodeServices.layer)));
