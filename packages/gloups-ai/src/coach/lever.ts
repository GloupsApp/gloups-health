import { mondayOf } from '@gloups/domain/rules/calendar';
import { type Lever, type LeverKind, leverWeek } from '@gloups/domain/rules/lever';
import type { DayPoint } from '@gloups/domain/rules/progress';
import * as Arr from 'effect/Array';

const RULE: Record<LeverKind, (target: number) => string> = {
  protein: (target) => `au moins ${target} g de protéines dans la journée`,
  fiber: (target) => `au moins ${target} g de fibres dans la journée`,
  budget: (target) =>
    target > 0 ? `pas plus de ${target} kcal au-dessus de l'objectif du jour` : "rester dans l'objectif du jour",
  logged: () => 'noter sa journée en entier',
};

/** The lever with the rule it is kept by, for the model to quote back. */
export const leverRule = ({ kind, target, title }: Lever): string => `${title} (${RULE[kind](target)})`;

/** Where the week's lever stands, or the invitation to choose one. */
export function leverLine(input: {
  readonly lever: Lever | null;
  readonly days: readonly DayPoint[];
  readonly today: string;
}): string {
  const { days, lever, today } = input;
  if (lever === null) {
    return "Pas encore de défi de la semaine: quand elle demande un conseil de fond, propose-lui une habitude à tenir cette semaine et fixe-la avec set_lever si elle l'accepte.";
  }
  const week = leverWeek(lever, days, today);
  const kept = Arr.countBy(week, (day) => day === 'kept');
  if (lever.weekOf === mondayOf(today)) {
    const past = Arr.countBy(week, (day) => day !== 'ahead');
    return `Défi de cette semaine: ${leverRule(lever)}, tenu ${kept} ${kept === 1 ? 'jour' : 'jours'} sur ${past} déjà passés. Parles-en quand c'est utile, sans le ressasser.`;
  }
  return `Défi de la semaine du ${lever.weekOf}: ${leverRule(lever)}, tenu ${kept} jours sur 7. Rien de fixé cette semaine: propose de le garder, de le monter d'un cran ou d'en changer quand elle demande un conseil.`;
}
