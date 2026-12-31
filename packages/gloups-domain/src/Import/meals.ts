import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';
import * as Rec from 'effect/Record';

import { dayOf, type DayId } from '../Day/Day.id.ts';
import { rescaledLine, type Scaling } from '../Day/figures.ts';
import { type DayLine, type DayMeal, lineAfter, lineId, linesOf } from '../Day/Meal.ts';
import { dayKey, DEFAULT_TIME_ZONE } from '../rules/calendar.ts';
import type { Person } from './PersonRows.ts';

/** The day of an instant on the person's clock, as the old server read it. */
export function dayAt({ profile, user }: Person): (at: number) => DayId {
  const timeZone = profile[0]?.timeZone ?? DEFAULT_TIME_ZONE;
  return (at) => dayOf(user.id, dayKey(at, timeZone));
}

type Item = Person['mealItem'][number];

const byPosition = Order.mapInput(Order.Number, ({ position }: { readonly position: number }) => position);

/**
 * The lines of each meal, in its order. A food added once another was taken out
 * can share the place of the last one: those keep the order of their names,
 * which the rows come in.
 */
function itemsByMeal({ mealItem }: Person) {
  return Rec.map(
    Arr.groupBy(mealItem, ({ mealId }) => mealId),
    (items) => Arr.sort(items, byPosition),
  );
}

/** What each line is called from now on, by the name it had. */
export function lineNames(person: Person): ReadonlyMap<string, string> {
  return new Map(
    Arr.flatMap(Rec.toEntries(itemsByMeal(person)), ([mealId, items]) =>
      Arr.map(items, ({ id }, place) => [id, lineId(mealId, place)] as const),
    ),
  );
}

/**
 * The half of the range that was kept, as the share of the total it is now
 * worked out from. A range cut off at zero is as wide as its other half.
 */
function spreadOf({ kcalHigh, kcalLow, totalKcal }: Person['meal'][number]): number {
  if (totalKcal <= 0) return 0;
  const width = kcalLow > 0 ? (kcalHigh - kcalLow) / 2 : kcalHigh - totalKcal;
  return Math.max(0, width) / totalKcal;
}

function foodOf({ alternatives, confidence, hidden, id: _id, mealId: _meal, name, position: _at, ...portion }: Item) {
  return { name, hidden, confidence, alternatives: alternatives ?? [], portion };
}

/**
 * The line with what else its food could be. The old server moved the food alone
 * when its meal was told another reference or another share, so what it kept of
 * the others is for the food as it was first served.
 */
function withAlternatives(line: DayLine, scaling: Scaling): DayLine {
  if (line.unscaled === null) return line;
  const unscaled = { ...line.unscaled, alternatives: line.alternatives };
  return { ...line, unscaled, alternatives: rescaledLine({ ...line, unscaled }, scaling).alternatives };
}

/** Every meal as a day keeps it, and when it was logged. */
export function mealsOf(person: Person): ReadonlyArray<{ readonly meal: DayMeal; readonly loggedAt: number }> {
  const items = itemsByMeal(person);
  const photos = Arr.groupBy(person.mealPhoto, ({ mealId }) => mealId);
  return Arr.map(person.meal, (row) => {
    const { createdAt: loggedAt, eatenAt, eatenShare, id, mealType, model, scale, scaleFactor, source, title } = row;
    const taken = Arr.sort(photos[id] ?? [], byPosition);
    const plate = {
      id,
      eatenAt,
      mealType,
      source,
      title,
      model,
      spread: spreadOf(row),
      scale,
      scaleFactor,
      eatenShare,
      photos: Arr.map(taken, ({ key }) => key),
      nextLine: 0,
    };
    const lines = { meal: plate, foods: Arr.map(items[id] ?? [], foodOf) };
    const said = Arr.map(linesOf(lines), (line) => withAlternatives(line, plate));
    return { loggedAt, meal: { ...plate, items: said, nextLine: lineAfter(lines) } };
  });
}
