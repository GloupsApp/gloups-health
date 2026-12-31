import type { BodyFacts } from '@gloups/domain/rules/body';
import { mondayOf, utcDay } from '@gloups/domain/rules/calendar';
import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';
import * as Rec from 'effect/Record';
import * as Str from 'effect/String';

/** One average for each period, in the order of the readings. */
const averagesBy =
  (periodOf: (day: string) => string) =>
  (weighIns: BodyFacts['weighIns']): readonly string[] =>
    Arr.map(Rec.toEntries(Arr.groupBy(weighIns, ({ at }) => periodOf(utcDay(at)))), ([period, readings]) => {
      const mean = Num.sumAll(Arr.map(readings, ({ kg }) => kg)) / readings.length;
      return `${period}: ${Num.round(mean, 1)} kg`;
    });

export const monthlyWeights = averagesBy(Str.slice(0, 7));
export const weeklyWeights = averagesBy((day) => `semaine du ${mondayOf(day)}`);
