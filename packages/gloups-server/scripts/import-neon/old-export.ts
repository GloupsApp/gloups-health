import type { assembleExport } from '@gloups/domain/Export/assemble-export';
import { MACROS } from '@gloups/domain/Import/PersonRows';
import { isPaid } from '@gloups/domain/rules/billing';
import { MealType } from '@gloups/domain/rules/meal';
import { Array as Arr, DateTime, Number as Num, Option, Order, Record as Rec, String as Str, Struct } from 'effect';
import { canonical } from '../../src/Cutover/digest.ts';
import type { PersonToMove } from './people.ts';
import type { RawRow } from './source.ts';

/** Every part of the file but when it was made. */
export type Exported = Omit<ReturnType<typeof assembleExport>, 'exportedAt'>;

const capitals = (value: unknown) => Str.toUpperCase(String(value));
const list = (value: unknown): readonly unknown[] => (Arr.isArray(value) ? value : []);
const day = (value: unknown) => Str.slice(0, 10)(String(value));
const by = (column: string) => Order.mapInput(Order.String, (row: RawRow) => String(row[column]));
const byNumber = (column: string) => Order.mapInput(Order.Number, (row: RawRow) => Number(row[column]));

const PORTION = ['quantity', 'unit', 'grams', 'kcal', ...MACROS] as const;

/** To the tenth, as the old server kept a meal's macros. */
const added = (lines: readonly RawRow[], macro: (typeof MACROS)[number]) =>
  Num.round(Arr.reduce(lines, 0, (sum, line) => sum + Number(line[macro])), 1);

/** What an older version of the old server left out of a JSON column, as its app read it. */
const given = (value: unknown, defaults: RawRow) =>
  Arr.map(list(value), (one) => (typeof one === 'object' && one !== null ? { ...defaults, ...one } : one));

/**
 * What the old server's "export my data" said of a person, worked out from their
 * rows as `readExport` did, to hold against the new server's. It differs from
 * that file where the file was wrong or said less:
 *
 * - a meal's macros are those of its lines: the old server wrote the ethanol of
 *   a scanned drink on its line and left its meal at 0;
 * - what an older version left out of an ingredient or a favourite is written out;
 * - a plan that has run out is FREE, as the old server treated it.
 */
export function oldExport({ now, person }: {
  readonly person: PersonToMove;
  readonly now: number;
}): Readonly<Record<keyof Exported, unknown>> {
  const { email, rows, signIn } = person;
  const { user, subscription } = rows;
  const paidUntil = Arr.head(subscription).pipe(
    Option.flatMap(({ expiresAt }) => (typeof expiresAt === 'string' ? DateTime.make(expiresAt) : Option.none())),
    Option.map(DateTime.toEpochMillis),
    Option.getOrNull,
  );
  const lines = Arr.groupBy(rows.mealItem, ({ mealId }) => String(mealId));
  return {
    account: {
      createdAt: user['createdAt'],
      email,
      // The sign-in library calls a password a credential.
      signInWith: Arr.map(Arr.sort(signIn, by('createdAt')), ({ providerId }) =>
        capitals(providerId === 'credential' ? 'email' : providerId),
      ),
      tier: isPaid({ paid: user['tier'] === 'paid', paidUntil }, now) ? 'PAID' : 'FREE',
      healthConsentVersion: user['healthConsentVersion'],
      healthConsentAt: user['healthConsentAt'],
    },
    profile: Arr.head(rows.profile).pipe(
      Option.map(({ updatedAt: _updated, userId: _user, ...profile }) => ({
        ...profile,
        sex: capitals(profile['sex']),
        activityLevel: capitals(profile['activityLevel']),
        goal: capitals(profile['goal']),
        skippedMoments: Arr.map(list(profile['skippedMoments']), capitals),
      })),
      Option.getOrNull,
    ),
    kitchen: {
      ...Struct.pick(user, ['household', 'diet', 'dislikes', 'cookingLevel', 'novelty']),
      equipment: list(user['equipment']),
      allergies: list(user['allergies']),
      pantry: list(user['pantry']),
    },
    meals: Arr.map(Arr.sort(rows.meal, by('eatenAt')), (meal) => {
      // Two lines can share a place: then their names decide, as they do for the import.
      const items = Arr.sort(lines[String(meal['id'])] ?? [], Order.combine(byNumber('position'), by('id')));
      return {
        ...Struct.pick(meal, ['eatenAt', 'title', 'totalKcal', 'eatenShare']),
        mealType: capitals(meal['mealType']),
        source: capitals(meal['source']),
        status: capitals(meal['status']),
        ...Rec.fromEntries(Arr.map(MACROS, (macro) => [macro, added(items, macro)] as const)),
        items: Arr.map(items, Struct.pick(['name', ...PORTION])),
      };
    }),
    weighIns: Arr.map(Arr.sort(rows.weightEntry, by('measuredAt')), ({ kg, measuredAt, source }) => ({
      measuredAt,
      kg,
      source: capitals(source),
    })),
    activityDays: Arr.map(Arr.sort(rows.activityDay, by('date')), ({ activeKcal, date, source, steps }) => ({
      date: day(date),
      activeKcal,
      steps,
      source: capitals(source),
    })),
    plannedMeals: Arr.map(
      Arr.sort(
        rows.plannedMeal,
        Order.combine(
          by('date'),
          Order.mapInput(Order.Number, ({ mealType }: RawRow) =>
            Arr.findFirstIndex(MealType.literals, (one) => one === mealType).pipe(Option.getOrElse(() => -1)),
          ),
        ),
      ),
      (plan) => ({
        date: day(plan['date']),
        mealType: capitals(plan['mealType']),
        ...Struct.pick(plan, [
          'title', 'totalKcal', 'proteinG', 'carbG', 'fatG', 'fiberG', 'minutes', 'description', 'steps',
        ]),
        ingredients: given(plan['ingredients'], { quantity: null, alternative: null }),
      }),
    ),
    favorites: Arr.map(Arr.sort(rows.favorite, by('createdAt')), ({ createdAt, items, kind, title, totalKcal }) => ({
      kind: capitals(kind),
      title,
      totalKcal,
      items: given(items, { grams: null, hidden: false, fiberG: 0, alcoholG: 0 }),
      createdAt,
    })),
    coachMessages: Arr.map(Arr.sort(rows.coachMessage, byNumber('sequence')), Struct.pick(['role', 'content', 'createdAt'])),
  };
}

const oneOf = (value: unknown) => Arr.map(Arr.isArray(value) ? value : [value], canonical);

/**
 * The parts of two exports that differ, and in how many of their entries. An
 * entry is held against the other's as a whole. Two of one instant can come in
 * either order: what matters is that each is there as often as it was.
 */
export function differences({ now, old }: {
  readonly old: Readonly<Record<string, unknown>>;
  readonly now: Readonly<Record<string, unknown>>;
}): string[] {
  const parts = Arr.dedupe([...Rec.keys(old), ...Rec.keys(now)]);
  return Arr.flatMap(parts, (part) => {
    const [were, are] = [oneOf(old[part] ?? null), oneOf(now[part] ?? null)];
    const left = new Map<string, number>();
    for (const one of were) left.set(one, (left.get(one) ?? 0) + 1);
    for (const one of are) left.set(one, (left.get(one) ?? 0) - 1);
    const apart = Arr.reduce([...left.values()], 0, (sum, count) => sum + Math.max(0, count));
    return apart === 0 && were.length === are.length ? [] : [`${part} (${apart} of ${were.length}, now ${are.length})`];
  });
}
