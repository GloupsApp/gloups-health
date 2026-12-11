import { AccountExport } from '../application/account-export';
import { eq } from 'drizzle-orm';
import { Array as Arr, DateTime, Effect, Layer, String as Str } from 'effect';
import { Database } from '../../db/database';
import {
  account as signInAccount,
  activityDay,
  coachMessage,
  favorite,
  plannedMeal,
  profile,
  user,
  weightEntry,
} from '../../db/schema';
import { AccountGone } from '../../shared/domain/refusals';
import { kitchenColumns } from './kitchen-reader';

/** The export keeps the format people already hold copies of. */
function capitals(value: string) {
  return Str.toUpperCase(value);
}

/** Exports the fields a person can take with them from a single database snapshot. */
function readExport(db: Database['Service'], userId: string) {
  return db.transaction(
    (tx) =>
      Effect.gen(function* () {
        const [account] = yield* tx
          .select({
            createdAt: user.createdAt,
            email: user.email,
            tier: user.tier,
            healthConsentVersion: user.healthConsentVersion,
            healthConsentAt: user.healthConsentAt,
            kitchen: kitchenColumns,
            profile: {
              sex: profile.sex,
              birthYear: profile.birthYear,
              heightCm: profile.heightCm,
              weightKg: profile.weightKg,
              activityLevel: profile.activityLevel,
              goal: profile.goal,
              rateKgPerWeek: profile.rateKgPerWeek,
              targetWeightKg: profile.targetWeightKg,
              timeZone: profile.timeZone,
              expecting: profile.expecting,
              skippedMoments: profile.skippedMoments,
            },
          })
          .from(user)
          .leftJoin(profile, eq(profile.userId, user.id))
          .where(eq(user.id, userId));
        if (account === undefined) return yield* AccountGone.make({});

        const ways = yield* tx
          .select({ providerId: signInAccount.providerId })
          .from(signInAccount)
          .where(eq(signInAccount.userId, userId))
          .orderBy(signInAccount.createdAt);

        const meals = yield* tx.query.meal.findMany({
          where: { userId },
          orderBy: { eatenAt: 'asc' },
          columns: {
            eatenAt: true,
            mealType: true,
            source: true,
            status: true,
            title: true,
            totalKcal: true,
            proteinG: true,
            carbG: true,
            fatG: true,
            fiberG: true,
            alcoholG: true,
            eatenShare: true,
          },
          with: {
            items: {
              orderBy: { position: 'asc' },
              columns: {
                name: true,
                quantity: true,
                unit: true,
                grams: true,
                kcal: true,
                proteinG: true,
                carbG: true,
                fatG: true,
                fiberG: true,
                alcoholG: true,
              },
            },
          },
        });
        const weighIns = yield* tx
          .select({
            measuredAt: weightEntry.measuredAt,
            kg: weightEntry.kg,
            source: weightEntry.source,
          })
          .from(weightEntry)
          .where(eq(weightEntry.userId, userId))
          .orderBy(weightEntry.measuredAt);
        const activityDays = yield* tx
          .select({
            date: activityDay.date,
            activeKcal: activityDay.activeKcal,
            steps: activityDay.steps,
            source: activityDay.source,
          })
          .from(activityDay)
          .where(eq(activityDay.userId, userId))
          .orderBy(activityDay.date);
        const plannedMeals = yield* tx
          .select({
            date: plannedMeal.date,
            mealType: plannedMeal.mealType,
            title: plannedMeal.title,
            totalKcal: plannedMeal.totalKcal,
            proteinG: plannedMeal.proteinG,
            carbG: plannedMeal.carbG,
            fatG: plannedMeal.fatG,
            fiberG: plannedMeal.fiberG,
            minutes: plannedMeal.minutes,
            ingredients: plannedMeal.ingredients,
            description: plannedMeal.description,
            steps: plannedMeal.steps,
          })
          .from(plannedMeal)
          .where(eq(plannedMeal.userId, userId))
          .orderBy(plannedMeal.date, plannedMeal.mealType);
        const favorites = yield* tx
          .select({
            kind: favorite.kind,
            title: favorite.title,
            totalKcal: favorite.totalKcal,
            items: favorite.items,
            createdAt: favorite.createdAt,
          })
          .from(favorite)
          .where(eq(favorite.userId, userId))
          .orderBy(favorite.createdAt);
        const coachMessages = yield* tx
          .select({
            role: coachMessage.role,
            content: coachMessage.content,
            createdAt: coachMessage.createdAt,
          })
          .from(coachMessage)
          .where(eq(coachMessage.userId, userId))
          .orderBy(coachMessage.createdAt, coachMessage.sequence);

        return {
          exportedAt: yield* DateTime.nowAsDate,
          account: {
            createdAt: account.createdAt,
            email: account.email,
            // Better Auth calls a password a credential.
            signInWith: Arr.map(ways, ({ providerId }) => capitals(providerId === 'credential' ? 'email' : providerId)),
            tier: capitals(account.tier),
            healthConsentVersion: account.healthConsentVersion,
            healthConsentAt: account.healthConsentAt,
          },
          profile: account.profile && {
            ...account.profile,
            sex: capitals(account.profile.sex),
            activityLevel: capitals(account.profile.activityLevel),
            goal: capitals(account.profile.goal),
            skippedMoments: Arr.map(account.profile.skippedMoments ?? [], capitals),
          },
          kitchen: {
            ...account.kitchen,
            equipment: account.kitchen.equipment ?? [],
            allergies: account.kitchen.allergies ?? [],
            pantry: account.kitchen.pantry ?? [],
          },
          meals: Arr.map(meals, (meal) => ({
            ...meal,
            mealType: capitals(meal.mealType),
            source: capitals(meal.source),
            status: capitals(meal.status),
          })),
          weighIns: Arr.map(weighIns, (one) => ({ ...one, source: capitals(one.source) })),
          activityDays: Arr.map(activityDays, (day) => ({
            ...day,
            source: capitals(day.source),
            date: Str.slice(day.date.toISOString(), 0, 10),
          })),
          plannedMeals: Arr.map(plannedMeals, (meal) => ({
            ...meal,
            mealType: capitals(meal.mealType),
            date: Str.slice(meal.date.toISOString(), 0, 10),
          })),
          favorites: Arr.map(favorites, (one) => ({ ...one, kind: capitals(one.kind) })),
          coachMessages,
        };
      }),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

export const accountExportLayer = Layer.effect(
  AccountExport,
  Database.pipe(
    Effect.map((db) =>
      AccountExport.of({
        read: (userId) =>
          readExport(db, userId).pipe(Effect.catchIf((error) => error._tag !== 'AccountGone', Effect.die)),
      }),
    ),
  ),
);
