import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';
import * as Struct from 'effect/Struct';

import type { AccountState } from '../Account/Account.state.ts';
import type { BodyState } from '../Body/Body.state.ts';
import type { DayState } from '../Day/Day.state.ts';
import type { PinnedFavorite } from '../Kitchen/Favorites.state.ts';
import { isPaid } from '../rules/billing.ts';
import { favoriteKcal } from '../rules/favorite.ts';
import { Kitchen } from '../rules/kitchen.ts';
import { MealType, Portion, type Serving, totalsOf } from '../rules/meal.ts';
import { Plan } from '../rules/planned.ts';
import { Profile } from '../rules/profile.ts';
import type { Exchange } from './CoachExchange.view.ts';

/*
 * A copy of everything kept, in the format people already hold copies of:
 * instants are ISO text, and the words of a closed list are in capitals, but
 * for the kitchen's.
 */

const Meal = Schema.Struct({
  eatenAt: Schema.String,
  mealType: Schema.String,
  source: Schema.String,
  status: Schema.Literal('ANALYZED'),
  title: Schema.String,
  totalKcal: Schema.Int,
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
  alcoholG: Schema.Finite,
  eatenShare: Schema.Finite,
  items: Schema.Array(Schema.Struct({ name: Schema.String, ...Portion.fields })),
});

const PlannedMeal = Schema.Struct({
  date: Schema.String,
  mealType: Schema.String,
  ...Struct.omit(Plan.fields, ['doneMealId', 'batchId', 'note']),
});

const Favorite = Schema.Struct({
  kind: Schema.String,
  title: Schema.String,
  totalKcal: Schema.Int,
  items: Schema.Array(Schema.Struct({ name: Schema.String, hidden: Schema.Boolean, ...Portion.fields })),
  createdAt: Schema.String,
});

const Message = Schema.Struct({
  role: Schema.Literals(['user', 'assistant']),
  content: Schema.String,
  createdAt: Schema.String,
});

/** One turn with the coach: a question, then its answer when there was one. */
export const ExportedExchange = Schema.Array(Message);
export type ExportedExchange = typeof ExportedExchange.Type;

/** All that is not kept by the day, and the months to ask for. */
export const ExportedAccount = Schema.Struct({
  account: Schema.Struct({
    email: Schema.NullOr(Schema.String),
    signInWith: Schema.Array(Schema.String),
    tier: Schema.Literals(['FREE', 'PAID']),
    healthConsentVersion: Schema.NullOr(Schema.Int),
    healthConsentAt: Schema.NullOr(Schema.String),
  }),
  profile: Schema.NullOr(
    Schema.Struct({
      ...Profile.fields,
      sex: Schema.String,
      activityLevel: Schema.String,
      goal: Schema.String,
      skippedMoments: Schema.Array(Schema.String),
    }),
  ),
  kitchen: Schema.Struct({ ...Kitchen.fields, pantry: Schema.Array(Schema.String) }),
  weighIns: Schema.Array(Schema.Struct({ measuredAt: Schema.String, kg: Schema.Finite, source: Schema.String })),
  activityDays: Schema.Array(
    Schema.Struct({
      date: Schema.String,
      activeKcal: Schema.Finite,
      steps: Schema.Int,
      source: Schema.Literal('HEALTH'),
    }),
  ),
  favorites: Schema.Array(Favorite),
  /** Every month with a day kept, as `YYYY-MM`, oldest first. */
  months: Schema.Array(Schema.String),
});
export type ExportedAccount = typeof ExportedAccount.Type;

/** The meals of one month's days, eaten and planned. */
export const ExportedMonth = Schema.Struct({ meals: Schema.Array(Meal), plannedMeals: Schema.Array(PlannedMeal) });
export type ExportedMonth = typeof ExportedMonth.Type;

function iso(at: number): string {
  return DateTime.formatIso(DateTime.makeUnsafe(at));
}

const byDate = Order.mapInput(Order.String, (day: { readonly date: string }) => day.date);

const flat = ({ name, portion }: Pick<Serving, 'name' | 'portion'>) => ({ name, ...portion });

export function exportedAccount(kept: {
  readonly account: AccountState;
  readonly body: BodyState;
  readonly favorites: readonly PinnedFavorite[];
  readonly pantry: readonly string[];
  readonly email: string | null;
  readonly signInWays: readonly string[];
  readonly months: readonly string[];
  readonly now: number;
}): ExportedAccount {
  const { account, body, email, favorites, months, now, pantry, signInWays } = kept;
  const { consent, kitchen, plan } = account;
  const { activity, profile, weighIns } = body;
  return {
    account: {
      email,
      // The sign-in library calls a password a credential.
      signInWith: Arr.map(signInWays, (way) => Str.toUpperCase(way === 'credential' ? 'email' : way)),
      tier: isPaid(plan, now) ? 'PAID' : 'FREE',
      healthConsentVersion: consent?.version ?? null,
      healthConsentAt: consent === null ? null : iso(consent.givenAt),
    },
    profile: profile && {
      ...profile,
      sex: Str.toUpperCase(profile.sex),
      activityLevel: Str.toUpperCase(profile.activityLevel),
      goal: Str.toUpperCase(profile.goal),
      skippedMoments: Arr.map(profile.skippedMoments, Str.toUpperCase),
    },
    kitchen: { ...kitchen, pantry },
    weighIns: Arr.map(
      Arr.sort(weighIns, Order.mapInput(Order.Number, ({ at }: { readonly at: number }) => at)),
      ({ at, kg, source }) => ({ measuredAt: iso(at), kg, source: Str.toUpperCase(source) }),
    ),
    activityDays: Arr.map(Arr.sort(activity, byDate), (day) => ({ ...day, source: 'HEALTH' })),
    favorites: Arr.map(favorites, ({ items, kind, pinnedAt, title }) => ({
      kind: Str.toUpperCase(kind),
      title,
      totalKcal: favoriteKcal(items),
      items: Arr.map(items, (item) => ({ ...flat(item), hidden: item.hidden })),
      createdAt: iso(pinnedAt),
    })),
    months: Arr.sort(months, Order.String),
  };
}

type ExportedDay = Pick<DayState, 'meals' | 'plans'> & { readonly date: string };

export function exportedMonth(lived: readonly ExportedDay[]): ExportedMonth {
  const days = Arr.sort(lived, byDate);
  const moments = Order.mapInput(Order.Number, ({ mealType }: { readonly mealType: MealType }) =>
    MealType.literals.indexOf(mealType),
  );
  return {
    meals: Arr.flatMap(days, ({ meals }) =>
      Arr.map(meals, (meal) => {
        const { alcoholG, carbG, fatG, fiberG, proteinG, totalKcal } = totalsOf(meal);
        return {
          eatenAt: iso(meal.eatenAt),
          mealType: Str.toUpperCase(meal.mealType),
          source: Str.toUpperCase(meal.source),
          status: 'ANALYZED' as const,
          title: meal.title,
          totalKcal,
          proteinG,
          carbG,
          fatG,
          fiberG,
          alcoholG,
          eatenShare: meal.eatenShare,
          items: Arr.map(meal.items, flat),
        };
      }),
    ),
    plannedMeals: Arr.flatMap(days, ({ date, plans }) =>
      Arr.map(Arr.sort(plans, moments), ({ batchId: _box, doneMealId: _eaten, mealType, note: _note, ...plan }) => ({
        date,
        mealType: Str.toUpperCase(mealType),
        ...plan,
      })),
    ),
  };
}

export function exportedExchange({ answer, question }: Exchange): ExportedExchange {
  return [
    ...(question === null ? [] : [{ role: 'user' as const, content: question.content, createdAt: iso(question.at) }]),
    ...(answer === null ? [] : [{ role: 'assistant' as const, content: answer.content, createdAt: iso(answer.at) }]),
  ];
}
