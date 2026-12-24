import type { DayPoint, HungerFactor, NoProjection, Progress } from '@gloups/domain/rules/progress';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Num from 'effect/Number';

/** Why the target has no date, as the coach may say it. */
const NO_DATE: Record<NoProjection, (progress: Progress) => string> = {
  maintain: () => '',
  few_weights: ({ weighInsMissing }) => `, pas encore de date: il manque ${weighInsMissing} pesées pour une tendance`,
  reached: () => ', objectif déjà atteint',
  plateau: () => ', pas de date: la tendance est plate sur quatre semaines',
  wrong_way: () => ", pas de date: la tendance va dans l'autre sens que l'objectif",
  too_far: () => ', pas de date: au rythme actuel, plus de deux ans',
};

const HUNGRY_WHEN: Record<HungerFactor, string> = {
  snack: ', surtout les jours sans collation',
  protein: ', surtout les jours où les protéines restent basses',
};

export const signed = (value: number): string => `${value > 0 ? '+' : ''}${value}`;

/** Over at least one day. */
const average = (values: readonly number[]): number => Math.round(Num.sumAll(values) / values.length);

const isWritten = ({ complete, logged }: DayPoint): boolean => logged && complete;

function isWeekend({ date }: DayPoint): boolean {
  const weekday = DateTime.getPartUtc(DateTime.makeUnsafe(`${date}T12:00:00.000Z`), 'weekDay');
  return weekday === 0 || weekday === 6;
}

function roadLines(progress: Progress): readonly string[] {
  const { noProjection, projection, target } = progress;
  if (target === null) return [];
  const road = `Départ ${target.startKg} kg le ${target.startDate}, objectif ${target.kg} kg`;
  if (projection !== null) {
    const { earliest, latest, onDate } = projection;
    return [
      `${road}, atteint vers le ${onDate} au rythme actuel (entre le ${earliest} et ${latest === null ? 'plus tard' : `le ${latest}`}).`,
    ];
  }
  return [`${road}${noProjection === null ? '' : NO_DATE[noProjection](progress)}.`];
}

function weekLine(days: readonly DayPoint[]): string {
  const label = `Semaine du ${days[0]?.date ?? '?'}`;
  const written = Arr.filter(days, isWritten);
  if (written.length === 0) return `${label}: rien de complet noté.`;
  const averageOf = (value: (day: DayPoint) => number) => average(Arr.map(written, value));
  return `${label}: ${written.length} jours complets, ${averageOf((day) => day.consumedKcal)} kcal en moyenne pour un objectif du jour de ${averageOf((day) => day.budgetKcal)}, ${averageOf((day) => day.proteinG)} g de protéines, ${averageOf((day) => day.fiberG)} g de fibres.`;
}

function weekendLines(days: readonly DayPoint[]): readonly string[] {
  const weekend = Arr.filter(days, isWeekend);
  const weekdays = Arr.filter(days, (day) => !isWeekend(day));
  if (weekend.length < 2 || weekdays.length < 4) return [];
  const gap = (some: readonly DayPoint[]) => signed(average(Arr.map(some, (day) => day.consumedKcal - day.budgetKcal)));
  return [`Écart à l'objectif du jour: ${gap(weekdays)} kcal en semaine, ${gap(weekend)} kcal le week-end.`];
}

function balanceLines({ balance }: Progress): readonly string[] {
  if (balance === null) return [];
  const { eatenKcal, expectedKgPerWeek, observedKgPerWeek, spentKcal } = balance;
  const observed =
    observedKgPerWeek === null ? '' : `, ${signed(Num.round(observedKgPerWeek, 1))} kg observés sur la balance`;
  return [
    `Bilan sur quatre semaines: dépense estimée ${spentKcal} kcal par jour, mangé ${eatenKcal}, soit ${signed(expectedKgPerWeek)} kg par semaine attendus${observed}.`,
  ];
}

function hungerLines({ hunger: { answered, factor, hungry } }: Progress): readonly string[] {
  if (answered === 0) return [];
  return [`Faim le soir: ${hungry} soirs sur ${answered} renseignés${factor === null ? '' : HUNGRY_WHEN[factor]}.`];
}

function biasLines({ corrections }: Progress): readonly string[] {
  if (corrections === null || Math.abs(corrections.bias) < 0.05) return [];
  return [
    `Ses rectifications montrent que les estimations ${corrections.bias > 0 ? 'surestiment' : 'sous-estiment'} ses portions d'environ ${Math.round(Math.abs(corrections.bias) * 100)} %.`,
  ];
}

/**
 * The long view, read from what the progress screen already computed: the road
 * to the goal, the last four weeks, and what keeps coming back.
 */
export function overview(progress: Progress): readonly string[] {
  // Four finished weeks; today is still being eaten.
  const finished = progress.month.slice(-29, -1);
  return [
    ...roadLines(progress),
    `Régularité: ${progress.consistency.logged} jours notés sur les ${progress.consistency.of} derniers.`,
    ...Arr.map([21, 14, 7, 0], (from) => weekLine(finished.slice(from, from + 7))),
    ...weekendLines(Arr.filter(finished, isWritten)),
    ...balanceLines(progress),
    ...hungerLines(progress),
    ...biasLines(progress),
  ];
}
