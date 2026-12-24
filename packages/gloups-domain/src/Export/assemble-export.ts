import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Order from 'effect/Order';

import type { ExportedAccount, ExportedExchange, ExportedMonth } from './exported.ts';

const byHour = Order.mapInput(Order.String, (meal: { readonly eatenAt: string }) => meal.eatenAt);

/**
 * The file a person takes with them: `ExportAccount`, then `ExportMonth` for
 * each of its months, in that order, and every page of `ExportCoach`. No one
 * request reads years of days.
 */
export function assembleExport(parts: {
  readonly account: ExportedAccount;
  readonly months: readonly ExportedMonth[];
  readonly exchanges: readonly ExportedExchange[];
  /** When they signed up, as their session says: the sign-in library alone knows. */
  readonly createdAt: number;
  readonly exportedAt: number;
}) {
  const { account, createdAt, exchanges, exportedAt, months } = parts;
  const iso = (at: number) => DateTime.formatIso(DateTime.makeUnsafe(at));
  return {
    exportedAt: iso(exportedAt),
    account: { createdAt: iso(createdAt), ...account.account },
    profile: account.profile,
    kitchen: account.kitchen,
    // A meal is on the day it was lived, whose month can differ from that of its instant.
    meals: Arr.sort(
      Arr.flatMap(months, ({ meals }) => meals),
      byHour,
    ),
    weighIns: account.weighIns,
    activityDays: account.activityDays,
    plannedMeals: Arr.flatMap(months, ({ plannedMeals }) => plannedMeals),
    favorites: account.favorites,
    coachMessages: Arr.flatten(exchanges),
  };
}
