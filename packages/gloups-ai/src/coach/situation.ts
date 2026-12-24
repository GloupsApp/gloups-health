import type { CoachSituation } from '@gloups/domain/Ai/CoachVoice';
import { dayKey } from '@gloups/domain/rules/calendar';
import type { MealType } from '@gloups/domain/rules/meal';
import type { DayPoint } from '@gloups/domain/rules/progress';
import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';

import { localMoment } from '../meals/clock.ts';
import { usualText } from '../meals/record.ts';
import { describeKitchen } from '../plans/kitchen.ts';
import { MOMENT } from '../plans/lines.ts';
import { GOAL_LABEL } from '../tips/prompt.ts';
import { leverLine } from './lever.ts';
import { overview, signed } from './overview.ts';
import { monthlyWeights } from './weights.ts';

/** A plan may put a dessert there; a day has a snack. */
const MOMENT_LABEL: Record<MealType, string> = { ...MOMENT, snack: 'collation' };
const momentsOf = (moments: readonly MealType[]): string =>
  Arr.join(
    Arr.map(moments, (moment) => MOMENT_LABEL[moment]),
    ', ',
  );

const bullets = (lines: readonly string[]): string =>
  Arr.join(
    Arr.map(lines, (line) => `- ${line}`),
    '\n',
  );
/** A part of the message under its own title, left out when there is nothing in it. */
const part = ({ lines, title }: { readonly title: string; readonly lines: readonly string[] }): string =>
  lines.length === 0 ? '' : `\n\n${title}:\n${bullets(lines)}`;

function weightLine({ progress: { latestKg, target, trend }, record, weighIns }: CoachSituation): string {
  if (latestKg === null && target === null) return '';
  const { timeZone } = record;
  const last = weighIns.at(-1);
  const weighed =
    last === undefined
      ? ''
      : ` le ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone }).format(last.at)}`;
  const rate =
    trend === null
      ? ''
      : `, tendance ${signed(Num.round(trend.ratePerWeekKg, 1))} kg par semaine (à ${trend.rateErrorKg} kg près)`;
  return `\nPoids: ${latestKg ?? '?'} kg${weighed}${rate}${target === null ? '' : `, visé ${target.kg} kg`}`;
}

function averageLine(days: readonly DayPoint[]): string {
  // Today is still running, and an empty day is a gap in the record rather
  // than a day at zero.
  const past = days.slice(0, -1);
  const logged = Arr.filter(past, (day) => day.logged);
  if (logged.length === 0) return '';
  const eaten = Num.sumAll(Arr.map(logged, (day) => day.consumedKcal));
  const asked = Num.sumAll(Arr.map(logged, (day) => day.budgetKcal));
  const missing = past.length - logged.length;
  const gaps = missing === 0 ? '' : `, ${missing} ${missing === 1 ? 'jour' : 'jours'} sans rien de noté`;
  return `\nMoyenne des jours notés: ${Math.round(eaten / logged.length)} kcal, ${signed(Math.round((eaten - asked) / logged.length))} par rapport à l'objectif du jour${gaps}`;
}

function weekText(month: readonly DayPoint[]): string {
  const days = month.slice(-7);
  if (days.length === 0) return '- rien de noté pour le moment';
  const lines = Arr.map(days, ({ budgetKcal, consumedKcal, date, logged }) =>
    logged ? `${date}: ${consumedKcal} kcal sur ${budgetKcal}` : `${date}: rien noté`,
  );
  return `${bullets(lines)}${averageLine(days)}`;
}

/** What they do and do not eat, by habit, by body and by taste. */
const tableLines = ({ day, expecting, kitchen, skippedMoments }: CoachSituation): readonly string[] => [
  ...(skippedMoments.length === 0
    ? []
    : [
        `Elle saute d'habitude: ${momentsOf(skippedMoments)}. C'est voulu, en jeûne par exemple: ne lui propose pas ce repas, et une journée sans lui est complète.`,
      ]),
  ...(day.fasted.length === 0 ? [] : [`Aujourd'hui elle a sauté: ${momentsOf(day.fasted)}.`]),
  ...(expecting
    ? [
        'Elle est enceinte ou allaite: jamais de déficit, et ses besoins se voient avec sa sage-femme ou son médecin.',
      ]
    : []),
  ...describeKitchen(kitchen),
];

/** Where the person stands. The figures are those of their screens, so the coach never contradicts one. */
export function situationText(situation: CoachSituation): string {
  const { day, goal, lever, now, progress, record, weighIns } = situation;
  const { corrections, habits, portions } = usualText(record);
  const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: record.timeZone });

  const macros = Arr.map(
    [
      { label: 'protéines', ...day.protein },
      { label: 'glucides', ...day.carb },
      { label: 'lipides', ...day.fat },
      { label: 'fibres', ...day.fiber },
    ],
    ({ consumedG, label, targetG }) => `${label} ${Math.round(consumedG)}/${Math.round(targetG)} g`,
  );
  const eaten = Arr.map(
    day.meals,
    ({ eatenAt, id, mealType, title, totalKcal }) =>
      `${MOMENT_LABEL[mealType]} à ${clock.format(eatenAt)} (id ${id}): ${title}, ${totalKcal} kcal`,
  );
  const planned = Arr.map(
    day.planned,
    ({ mealType, title, totalKcal }) => `${MOMENT_LABEL[mealType]}: ${title}, ${totalKcal} kcal`,
  );
  const afterPlanned =
    planned.length === 0 ? '' : `\nReste après le prévu: ${day.remainingKcal - day.plannedKcal} kcal`;
  const seen = [...overview(progress), leverLine({ lever, days: progress.month, today: dayKey(now, record.timeZone) })];

  return `Chez elle: ${localMoment(now, record.timeZone)}
Objectif: ${GOAL_LABEL[goal]}${weightLine(situation)}${part({ title: "Vue d'ensemble", lines: seen })}

Objectif du jour: ${day.budgetKcal} kcal
Déjà mangé: ${day.consumedKcal} kcal
Reste: ${day.remainingKcal} kcal${afterPlanned}
Macros du jour: ${Arr.join(macros, ', ')}

Mangé aujourd'hui:
${eaten.length === 0 ? '- rien pour le moment' : bullets(eaten)}${part({ title: 'Prévu pour la suite de la journée', lines: planned })}

Sept derniers jours:
${weekText(progress.month)}${part({ title: 'Son poids, moyenne par mois', lines: monthlyWeights(weighIns) })}${habits === '' ? '' : `\n\nCe qu'elle mange souvent:\n${habits}`}

${Arr.join(tableLines(situation), '\n')}${portions === '' ? '' : `\n\nCe qu'elle sert vraiment, d'après ses rectifications:\n${portions}`}${part({ title: 'Ses dernières corrections', lines: corrections })}`;
}
