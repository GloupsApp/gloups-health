import { Array as Arr, DateTime, Function, Number as Num, String as Str } from 'effect';
import {
  dayKey,
  leverWeek,
  mondayOf,
  unitLabel,
  type DayPoint,
  type Lever,
  type LeverKind,
  type Progress,
  type Goal,
  type MealType,
} from '@gloups/contracts';
import type { Language } from '../../shared/domain/language';
import { atWallClock, daysBefore } from '../../shared/domain/wall-clock';

/**
 * The thread of a conversation, not its transcript. An answer that ran long
 * must not push the day's numbers out of the prompt, so the window is counted
 * in characters and the oldest turns fall off first.
 */
const HISTORY_CHARS = 2500;

/** A meal the coach touched in a turn, kept with the answer so the thread can show it. */
export interface CoachMeal {
  id: string;
  title: string;
  totalKcal: number;
  action: 'logged' | 'fixed' | 'removed';
  /** Set on an addition taken back out of the journal since. */
  undone?: boolean;
}

export const MOMENT_LABEL: Record<MealType, string> = {
  breakfast: 'petit-déjeuner',
  lunch: 'déjeuner',
  dinner: 'dîner',
  snack: 'collation',
};

export const GOAL_LABEL: Record<Goal, string> = {
  lose: 'perdre du poids',
  maintain: 'maintenir son poids',
  gain: 'prendre du muscle',
};

export /** How each lever reads as a rule the model can quote back. */
const LEVER_RULE: Record<LeverKind, (target: number) => string> = {
  protein: (target) => `au moins ${target} g de protéines dans la journée`,
  fiber: (target) => `au moins ${target} g de fibres dans la journée`,
  budget: (target) =>
    target > 0
      ? `pas plus de ${target} kcal au-dessus de l'objectif du jour`
      : "rester dans l'objectif du jour",
  logged: () => 'noter sa journée en entier',
};

export const ACTION_LABEL: Record<CoachMeal['action'], string> = {
  logged: 'noté',
  fixed: 'corrigé',
  removed: 'retiré',
};

/** The past turns that fit, oldest first, with what each did to the journal. */
export function threadWindow(
  past: readonly { role: string; content: string; meals: readonly CoachMeal[] }[],
): string {
  const kept: string[] = [];
  let budget = HISTORY_CHARS;
  for (const message of past) {
    // What a turn did to the journal travels with its words, so "annule ça"
    // has something to point at.
    const done = Arr.join(
      Arr.map(message.meals, (meal) => `${ACTION_LABEL[meal.action]}: ${meal.title}, ${meal.totalKcal} kcal`),
      '; ',
    );
    const line = `${message.role === 'user' ? 'Elle' : 'Toi'}: ${message.content}${done === '' ? '' : ` [${done}]`}`;
    if (line.length > budget) break;
    budget -= line.length;
    kept.unshift(line);
  }
  return Arr.join(kept, '\n\n');
}

/** The same words, for a person who reads English. */
const ACTION_LABEL_EN: Record<CoachMeal['action'], string> = {
  logged: 'logged',
  fixed: 'fixed',
  removed: 'removed',
};

/**
 * A turn that ran out of rounds, or ended on a card with no words, may still
 * have done what was asked. This one the person reads as it is, so it is
 * written in their language.
 */
export const replyOf: {
  (touched: readonly CoachMeal[], language: Language, showedPlate?: boolean): (answer: string) => string;
  (answer: string, touched: readonly CoachMeal[], language: Language, showedPlate?: boolean): string;
} = Function.dual(
  (args) => typeof args[0] === 'string',
  (answer: string, touched: readonly CoachMeal[], language: Language, showedPlate: boolean = false): string => {
  if (answer.length > 0) return answer;
  if (language === 'fr') {
    if (touched.length > 0) {
      return Arr.join(
        Arr.map(touched, (meal) => `${meal.title} ${ACTION_LABEL[meal.action]}, ${meal.totalKcal} kcal.`),
        ' ',
      );
    }
    return showedPlate ? 'Voici une idée, avec les quantités juste en dessous.' : "Je n'ai pas réussi à aller au bout, reformule ?";
  }
  if (touched.length > 0) {
    return Arr.join(
      Arr.map(touched, (meal) => `${meal.title} ${ACTION_LABEL_EN[meal.action]}, ${meal.totalKcal} cal.`),
      ' ',
    );
  }
  return showedPlate ? "Here's an idea, with the amounts just below." : "I couldn't get to the end of that. Could you rephrase?";
  },
);

/**
 * A plate card's quantity as the person reads it. The prompts keep unit codes
 * French so the app can translate them, but a card's quantity is plain text the
 * app shows as it is, so "1 c. à c." becomes "1 tsp" here. Anything that is not
 * a number then a known code is left alone.
 */
export const plateQuantity: {
  (language: Language): (quantity: string) => string;
  (quantity: string, language: Language): string;
} = Function.dual(2, (quantity: string, language: Language): string => {
  if (language === 'fr') return quantity;
  const match = /^(\d+(?:[.,]\d+)?)\s+(.+)$/u.exec(Str.trim(quantity));
  if (match === null) return quantity;
  const [, number = '', unit = ''] = match;
  const english = Str.replace(number, ',', '.');
  const label = unitLabel(unit, Number(english), language);
  return label === unit ? quantity : `${english} ${label}`;
});

/** Where the week's lever stands, or the invitation to choose one. */
export const leverLine: {
  (days: DayPoint[], today: string): (lever: Lever | null) => string;
  (lever: Lever | null, days: DayPoint[], today: string): string;
} = Function.dual(3, (lever: Lever | null, days: DayPoint[], today: string): string => {
  const thisWeek = mondayOf(today);
  if (lever === null) {
    return "Pas encore de défi de la semaine: quand elle demande un conseil de fond, propose-lui une habitude à tenir cette semaine et fixe-la avec set_lever si elle l'accepte.";
  }
  const week = leverWeek(lever, days, today);
  const kept = Arr.filter(week, (one) => one === 'kept').length;
  const rule = `${lever.title} (${LEVER_RULE[lever.kind](lever.target)})`;
  if (lever.weekOf === thisWeek) {
    const past = Arr.filter(week, (one) => one !== 'ahead').length;
    return `Défi de cette semaine: ${rule}, tenu ${kept} ${kept === 1 ? 'jour' : 'jours'} sur ${past} déjà passés. Parles-en quand c'est utile, sans le ressasser.`;
  }
  return `Défi de la semaine du ${lever.weekOf}: ${rule}, tenu ${kept} jours sur 7. Rien de fixé cette semaine: propose de le garder, de le monter d'un cran ou d'en changer quand elle demande un conseil.`;
});

const NO_DATE: Record<string, string> = {
  reached: 'objectif déjà atteint',
  plateau: 'pas de date: la tendance est plate sur quatre semaines',
  wrong_way: "pas de date: la tendance va dans l'autre sens que l'objectif",
  too_far: 'pas de date: au rythme actuel, plus de deux ans',
};

/**
 * The long view, read from what the progress screen already computed: the
 * road to the goal, the last four weeks, and what keeps coming back.
 */
export function overview(progress: Progress): string[] {
  const lines: string[] = [];

  if (progress.target !== null) {
    let road = `Départ ${progress.target.startKg} kg le ${progress.target.startDate}, objectif ${progress.target.kg} kg`;
    if (progress.projection !== null) {
      road += `, atteint vers le ${progress.projection.onDate} au rythme actuel (entre le ${progress.projection.earliest} et ${progress.projection.latest === null ? 'plus tard' : `le ${progress.projection.latest}`})`;
    } else if (progress.noProjection === 'few_weights') {
      road += `, pas encore de date: il manque ${progress.weighInsMissing} pesées pour une tendance`;
    } else if (progress.noProjection !== null && NO_DATE[progress.noProjection] !== undefined) {
      road += `, ${NO_DATE[progress.noProjection]}`;
    }
    lines.push(`${road}.`);
  }

  lines.push(
    `Régularité: ${progress.consistency.logged} jours notés sur les ${progress.consistency.of} derniers.`,
  );

  // Four finished weeks, most recent first; today is still being eaten.
  const finished = progress.month.slice(-29, -1);
  for (let week = 3; week >= 0; week -= 1) {
    const days = finished.slice(week * 7, week * 7 + 7);
    const counted = Arr.filter(days, (one) => one.logged && one.complete);
    const label = `Semaine du ${days[0]?.date ?? '?'}`;
    if (counted.length === 0) {
      lines.push(`${label}: rien de complet noté.`);
      continue;
    }
    lines.push(
      `${label}: ${counted.length} jours complets, ${average(counted, (one) => one.consumedKcal)} kcal en moyenne pour un objectif du jour de ${average(counted, (one) => one.budgetKcal)}, ${average(counted, (one) => one.proteinG)} g de protéines, ${average(counted, (one) => one.fiberG)} g de fibres.`,
    );
  }

  const counted = Arr.filter(finished, (one) => one.logged && one.complete);
  const weekend = Arr.filter(counted, (one) => isWeekend(one.date));
  const weekdays = Arr.filter(counted, (one) => !isWeekend(one.date));
  if (weekend.length >= 2 && weekdays.length >= 4) {
    const gap = (days: DayPoint[]) => average(days, (one) => one.consumedKcal - one.budgetKcal);
    lines.push(
      `Écart à l'objectif du jour: ${signed(gap(weekdays))} kcal en semaine, ${signed(gap(weekend))} kcal le week-end.`,
    );
  }

  if (progress.balance !== null) {
    const observed = progress.balance.observedKgPerWeek;
    lines.push(
      `Bilan sur quatre semaines: dépense estimée ${progress.balance.spentKcal} kcal par jour, mangé ${progress.balance.eatenKcal}, soit ${signed(progress.balance.expectedKgPerWeek)} kg par semaine attendus${observed === null ? '' : `, ${signed(Num.round(observed, 1))} kg observés sur la balance`}.`,
    );
  }

  if (progress.hunger.answered > 0) {
    const why =
      progress.hunger.factor === 'snack'
        ? ', surtout les jours sans collation'
        : progress.hunger.factor === 'protein'
          ? ', surtout les jours où les protéines restent basses'
          : '';
    lines.push(
      `Faim le soir: ${progress.hunger.hungry} soirs sur ${progress.hunger.answered} renseignés${why}.`,
    );
  }

  if (progress.corrections !== null && Math.abs(progress.corrections.bias) >= 0.05) {
    lines.push(
      `Ses rectifications montrent que les estimations ${progress.corrections.bias > 0 ? 'surestiment' : 'sous-estiment'} ses portions d'environ ${Math.round(Math.abs(progress.corrections.bias) * 100)} %.`,
    );
  }

  return lines;
}

function average(days: DayPoint[], value: (day: DayPoint) => number): number {
  let total = 0;
  for (const day of days) total += value(day);
  return Math.round(total / days.length);
}

function isWeekend(date: string): boolean {
  const weekday = DateTime.getPartUtc(DateTime.makeUnsafe(`${date}T12:00:00.000Z`), 'weekDay');
  return weekday === 0 || weekday === 6;
}

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${value}`;
}

/**
 * When a meal was eaten, from what she said: a day back and a time on her own
 * clock. Nothing said is now; a time still ahead today is now too.
 */
export const eatenAt: {
  (timeZone: string, daysAgo: number, time: string | undefined): (now: Date) => Date;
  (now: Date, timeZone: string, daysAgo: number, time: string | undefined): Date;
} = Function.dual(4, (now: Date, timeZone: string, daysAgo: number, time: string | undefined): Date => {
  if (daysAgo === 0 && time === undefined) return now;
  const [hours, minutes] = Arr.map(Str.split(time ?? '12:00', ':'), Number);
  const at = atWallClock(daysBefore(dayKey(now, timeZone), daysAgo), hours * 60 + minutes, timeZone);
  return at > now ? now : at;
});

/** One average per period, oldest first, for readings already in time order. */
export const averageBy: {
  (period: (date: Date) => string): (entries: { measuredAt: Date; kg: number }[]) => string[];
  (entries: { measuredAt: Date; kg: number }[], period: (date: Date) => string): string[];
} = Function.dual(2, (entries: { measuredAt: Date; kg: number }[], period: (date: Date) => string): string[] => {
  const sums = new Map<string, { total: number; count: number }>();
  for (const entry of entries) {
    const key = period(entry.measuredAt);
    const sum = sums.get(key);
    if (sum === undefined) sums.set(key, { total: entry.kg, count: 1 });
    else {
      sum.total += entry.kg;
      sum.count += 1;
    }
  }
  return Arr.map([...sums], ([key, sum]) => `${key}: ${Num.round(sum.total / sum.count, 1)} kg`);
});
