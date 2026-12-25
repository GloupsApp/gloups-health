import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { TipWriter } from '../Ai/TipWriter.ts';
import { Body } from '../Body/Body.aggregate.ts';
import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dateOf, DayId, isDayId } from '../Day/Day.id.ts';
import { Id } from '../Day/limits.ts';
import { MealNotFound } from '../Day/MealNotFound.rejection.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { mustOwn } from '../owned.ts';
import { daySummary } from '../rules/day.ts';
import { Language } from '../rules/language.ts';
import { totalsOf } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { MealTip, tipsWorthShowing } from './tips.ts';

/** What could make a meal just logged lighter, when anything is worth saying. It spends no allowance. */
export class MealTips extends Domain.Query(
  'MealTips',
  {
    input: { day: DayId, mealId: Id, language: Language },
    success: Schema.Array(MealTip),
    middleware: [Session, Throttle],
    rejects: [NotYours, MealNotFound],
  },
  { description: 'What could make a meal lighter: at most three changes, often none.' },
) {}

export const MealTipsLive = MealTips.toLayer(
  Effect.gen(function* () {
    // The aggregates and not their views, which can lag behind the meal this is asked about.
    const days = yield* Day;
    const bodies = yield* Body;
    const writer = yield* TipWriter;
    return Effect.fnUntraced(function* ({ day: id, language, mealId }) {
      yield* mustOwn(id, isDayId);
      const day = yield* days.get(Day.ref(id));
      // Its foods are about to change, so a proposal would be about another meal.
      if (Arr.some(day.reading, (one) => one.mealId === mealId && one.failed === null)) return [];
      const found = Arr.findFirst(day.meals, (one) => one.id === mealId);
      if (Option.isNone(found)) return yield* MealNotFound.make();
      const meal = found.value;

      // Fat the estimate only assumed is still being asked about: trimming it
      // before the answer proposes to cut what may not be on the plate.
      const lines = Arr.filter(meal.items, (line) => !line.hidden);
      if (lines.length === 0) return [];

      const { personId: person } = yield* CurrentPerson;
      const body = yield* bodies.get(Body.ref(person));
      const now = yield* Clock.currentTimeMillis;
      const proposed = yield* writer.write({
        person,
        language,
        goal: body.profile?.goal ?? 'maintain',
        title: meal.title,
        totalKcal: totalsOf(meal).totalKcal,
        lines,
        day: daySummary({ date: dateOf(id), day, body, now }),
      });
      return tipsWorthShowing({ proposed, lines, lineCount: meal.items.length });
    });
  }),
);
