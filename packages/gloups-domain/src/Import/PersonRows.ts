import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Order from 'effect/Order';
import * as Rec from 'effect/Record';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as SchemaTransformation from 'effect/SchemaTransformation';
import * as Struct from 'effect/Struct';

import { CoachMeal } from '../Ai/CoachActions.ts';
import { CoachPlate } from '../Ai/CoachVoice.ts';
import { withDefault } from '../Ai/limits.ts';
import { CookingSession, Dishes, Recipe, Slot } from '../Kitchen/CookingSession.ts';
import { isPersonId } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { ActivityDay, Verdict, WeighIn } from '../rules/body.ts';
import { MAX_ADJUST_KCAL } from '../rules/budget-review.ts';
import { Instant, TimeZone } from '../rules/calendar.ts';
import { HungerLevel } from '../rules/day.ts';
import { Favorite } from '../rules/favorite.ts';
import { Kitchen } from '../rules/kitchen.ts';
import { Lever } from '../rules/lever.ts';
import { Alternative, Food, Meal, MealSource, MealType, Portion } from '../rules/meal.ts';
import { Ingredient, PlannedMeal } from '../rules/planned.ts';
import { Profile } from '../rules/profile.ts';

/*
 * The rows of the server before the rebuild, as its queries give them and JSON
 * writes them: instants and days are ISO text, by UTC. Each schema names the
 * columns the model takes, and sets no limit the old server had: rows logged
 * under older rules come too.
 */

const At = Schema.DateTimeUtcFromString.pipe(
  Schema.decodeTo(
    Instant,
    SchemaTransformation.transform({ decode: DateTime.toEpochMillis, encode: (at) => DateTime.makeUnsafe(at) }),
  ),
);

/** A calendar day, kept as its midnight by UTC. */
const Day = Schema.DateTimeUtcFromString.pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform({ decode: DateTime.formatIsoDateUtc, encode: (date) => DateTime.makeUnsafe(date) }),
  ),
);

/** What the old server read as nothing when an older version had written it otherwise. */
const orNull = <S extends Schema.Constraint>(schema: S) =>
  Schema.NullOr(schema).pipe(Schema.catchDecoding(() => Effect.succeedSome(null)));

const positive = Schema.Finite.check(Schema.isGreaterThan(0));

export const MACROS = ['proteinG', 'carbG', 'fatG', 'fiberG', 'alcoholG'] as const;

/** The figures an older version did not write yet. */
const { alcoholG, fiberG, grams, ...portion } = Portion.fields;
const ServingRow = Schema.Struct({
  name: Schema.String,
  hidden: withDefault(Schema.Boolean, false),
  ...portion,
  grams: withDefault(grams, null),
  fiberG: withDefault(fiberG, 0),
  alcoholG: withDefault(alcoholG, 0),
});
const IngredientRow = Schema.Struct({
  name: Ingredient.fields.name,
  quantity: withDefault(Ingredient.fields.quantity, null),
  alternative: withDefault(Ingredient.fields.alternative, null),
});
const DishesRow = Schema.Struct({
  ...Dishes.fields,
  recipes: Schema.Array(
    Schema.Struct({
      ...Recipe.fields,
      why: withDefault(Recipe.fields.why, ''),
      mealType: withDefault(Recipe.fields.mealType, null),
    }),
  ),
  shopping: Schema.Array(
    Schema.Struct({ ...IngredientRow.fields, recipes: Schema.Int.pipe(Schema.Array, withDefault([])) }),
  ),
});

const row = { id: Schema.String, userId: Schema.String, createdAt: At };

const { doneMealId, batchId, note, ...plan } = PlannedMeal.fields;
const { weekOf, title: leverTitle, kind: leverKind, target } = Lever.fields;

/** The tables that hold what a person did, each by the name the old schema gives it. */
export const TABLES = {
  user: Schema.Struct({
    id: PersonId.check(Schema.makeFilter(isPersonId)),
    createdAt: At,
    tier: Schema.Literals(['free', 'paid']),
    quotaDate: Schema.NullOr(Day),
    quotaUsed: Schema.Int,
    coachWeek: Schema.NullOr(Day),
    coachUsed: Schema.Int,
    budgetAdjustKcal: Schema.Int.check(
      Schema.isBetween({ minimum: -MAX_ADJUST_KCAL, maximum: MAX_ADJUST_KCAL }),
    ),
    reviewAfter: Schema.NullOr(At),
    healthConsentVersion: Schema.NullOr(Schema.Int),
    healthConsentAt: Schema.NullOr(At),
    ...Kitchen.fields,
    equipment: Schema.NullOr(Kitchen.fields.equipment),
    allergies: Schema.NullOr(Kitchen.fields.allergies),
    pantry: Schema.String.pipe(Schema.Array, Schema.NullOr),
  }),
  subscription: Schema.Struct({
    userId: Schema.String,
    /** The product, or `expired`. */
    status: Schema.String,
    expiresAt: Schema.NullOr(At),
    updatedAt: At,
    lastEventAt: Schema.NullOr(At),
  }),
  profile: Schema.Struct({
    userId: Schema.String,
    updatedAt: At,
    ...Profile.fields,
    timeZone: TimeZone,
    skippedMoments: Schema.NullOr(Profile.fields.skippedMoments),
  }),
  weightEntry: Schema.Struct({
    id: row.id,
    userId: row.userId,
    measuredAt: At,
    kg: WeighIn.fields.kg,
    source: WeighIn.fields.source,
  }),
  weightTombstone: Schema.Struct({ userId: Schema.String, measuredAt: At }),
  activityDay: Schema.Struct({
    userId: Schema.String,
    ...ActivityDay.fields,
    date: Day,
    // The model has no other: nobody types a day of steps.
    source: Schema.Literal('health'),
  }),
  budgetAdjustment: Schema.Struct({
    ...row,
    ...Verdict.fields,
    acknowledgedAt: Schema.NullOr(At),
    undoneAt: Schema.NullOr(At),
  }),
  meal: Schema.Struct({
    ...row,
    eatenAt: At,
    mealType: MealType,
    source: MealSource,
    // The old server wrote no other.
    status: Schema.Literal('analyzed'),
    title: Schema.String,
    totalKcal: Schema.Int,
    kcalLow: Schema.Int,
    kcalHigh: Schema.Int,
    // A meal is the sum of its lines: these are read to be held against them.
    ...Struct.pick(Portion.fields, MACROS),
    model: Meal.fields.model,
    scale: Meal.fields.scale,
    // The way back to what was served divides by both.
    scaleFactor: positive,
    eatenShare: positive,
  }),
  mealItem: Schema.Struct({
    id: row.id,
    mealId: Schema.String,
    position: Schema.Int,
    name: Schema.String,
    hidden: Schema.Boolean,
    confidence: Food.fields.confidence,
    alternatives: Schema.Struct({ ...Alternative.fields, alcoholG: withDefault(alcoholG, 0) }).pipe(
      Schema.Array,
      orNull,
    ),
    ...Portion.fields,
  }),
  mealPhoto: Schema.Struct({
    id: row.id,
    mealId: Schema.String,
    key: Schema.String,
    position: Schema.Int,
  }),
  correction: Schema.Struct({ ...row, mealId: Schema.NullOr(Schema.String), text: Schema.String }),
  portionFix: Schema.Struct({
    ...row,
    source: MealSource,
    name: Schema.String,
    unit: Schema.String,
    saidQuantity: Schema.Finite,
    /** 0 for a food taken out. */
    realQuantity: Schema.Finite,
    saidKcal: Schema.Int,
    realKcal: Schema.Int,
  }),
  hungerDay: Schema.Struct({
    ...row,
    date: Day,
    level: Schema.Literals([0, 1, 2]).pipe(
      Schema.decodeTo(
        HungerLevel,
        SchemaTransformation.transform({
          decode: (level) => HungerLevel.literals[level],
          encode: (level) => (level === 'ok' ? 0 : level === 'hungry' ? 1 : 2),
        }),
      ),
    ),
  }),
  fastedMoment: Schema.Struct({ ...row, date: Day, mealType: MealType }),
  plannedMeal: Schema.Struct({
    ...row,
    date: Day,
    ...plan,
    ingredients: Schema.Array(IngredientRow),
    doneMealId,
    batchId,
    note,
  }),
  shoppingItem: Schema.Struct({
    ...row,
    ...Ingredient.fields,
    checked: Schema.Boolean,
    plannedMealId: Schema.NullOr(Schema.String),
    batchId: Schema.NullOr(Schema.String),
    usedFor: Schema.NullOr(Schema.String),
  }),
  favorite: Schema.Struct({
    ...row,
    kind: Favorite.fields.kind,
    title: Schema.String,
    items: Schema.Array(ServingRow),
    totalKcal: Schema.Int,
    sourceMealId: Schema.NullOr(Schema.String),
    sourceItemId: Schema.NullOr(Schema.String),
    uses: Schema.Int,
  }),
  batchCook: Schema.Struct({
    ...row,
    cookDate: Day,
    minutes: Schema.Int,
    plan: DishesRow,
    boxes: CookingSession.fields.boxes,
    confirmed: Schema.Boolean,
    people: Schema.Int,
    /** Empty on a session older than the column. */
    slots: Schema.Array(Slot),
    inBox: Schema.Boolean,
  }),
  coachMessage: Schema.Struct({
    ...row,
    /** The order they were written in: a question, then its answer. */
    sequence: Schema.Int,
    role: Schema.Literals(['user', 'assistant']),
    content: Schema.String,
    meals: CoachMeal.pipe(Schema.Array, orNull),
    /** `mealId` is the meal it became, once noted. */
    plate: orNull(Schema.Struct({ ...CoachPlate.fields, mealId: Schema.optionalKey(Schema.String) })),
  }),
  coachLever: Schema.Struct({ ...row, weekOf, title: leverTitle, kind: leverKind, target }),
};

export type Table = keyof typeof TABLES;

type RawRow = Readonly<Record<string, unknown>>;

/** Every row of one person: theirs by `userId`, and by `mealId` for the lines and photos of their meals. */
export type PersonRows = { readonly [T in Exclude<Table, 'user'>]: readonly RawRow[] } & { readonly user: RawRow };

const PersonSchema = Schema.Struct({ ...Struct.map(TABLES, Schema.Array), user: TABLES.user });
/** The same, once read. */
export type Person = typeof PersonSchema.Type;

/** A row the model cannot take: its table and its name, and nothing of what it holds. */
export interface UnmappedRow {
  readonly table: Table;
  readonly id: string;
}

/** The columns that name a row, where they are not `id`. */
const KEYS: { readonly [T in Table]?: readonly string[] } = {
  subscription: ['userId'],
  profile: ['userId'],
  weightTombstone: ['userId', 'measuredAt'],
  activityDay: ['userId', 'date'],
};

function nameOf(table: Table, raw: RawRow): UnmappedRow {
  return { table, id: Arr.join(Arr.map(KEYS[table] ?? ['id'], (key) => String(raw[key])), '/') };
}

/** The rows, whatever their table, that this is not true of. */
function rowsThatFail(rows: PersonRows, fits: (table: Table, raw: RawRow) => boolean): UnmappedRow[] {
  return Arr.flatMap(Rec.keys(TABLES), (table) =>
    Arr.flatMap(table === 'user' ? [rows.user] : rows[table], (raw) =>
      fits(table, raw) ? [] : [nameOf(table, raw)],
    ),
  );
}

/**
 * The rows of a person, or those that are not what they should be: another
 * person's, or a value the model has no word for. Each table is in the order of
 * its names: a database gives its rows in any, and the same person must always
 * make the same events.
 */
export function readPerson(rows: PersonRows): Result.Result<Person, UnmappedRow[]> {
  const unmapped = rowsThatFail(
    rows,
    (table, raw) =>
      (raw['userId'] === undefined || raw['userId'] === rows.user['id']) &&
      Result.isSuccess(Schema.decodeUnknownResult(TABLES[table])(raw)),
  );
  if (unmapped.length > 0) return Result.fail(unmapped);
  const { user, ...tables } = rows;
  const sorted = Rec.map(tables, (some, table) =>
    Arr.sort(some, Order.mapInput(Order.String, (raw: RawRow) => nameOf(table, raw).id)),
  );
  return Result.mapError(Schema.decodeUnknownResult(PersonSchema)({ ...sorted, user }), () => unmapped);
}
