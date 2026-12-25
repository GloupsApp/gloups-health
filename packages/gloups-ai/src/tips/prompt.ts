import type { TipBrief } from '@gloups/domain/Ai/TipWriter';
import type { Goal } from '@gloups/domain/rules/nutrition';
import * as Arr from 'effect/Array';

/** What someone is after, as the prompts say it. */
export const GOAL_LABEL: Record<Goal, string> = {
  lose: 'perdre du poids',
  maintain: 'maintenir son poids',
  gain: 'prendre du muscle',
};

/**
 * The same bytes for everyone, so the provider can cache it. What changes from
 * one person to the next goes in the message.
 */
export const TIPS_SYSTEM_PROMPT = `Tu regardes un repas que la personne vient de noter dans Gloups, une application française de suivi calorique, et tu décides s'il vaut la peine de lui proposer de l'ajuster avant qu'elle le mange.

La plupart du temps, la bonne réponse est de ne rien proposer: renvoie une liste vide. Propose seulement quand un geste simple sur une ligne change vraiment sa journée: ce repas lui fait dépasser son budget ou en mange presque tout le reste, une sauce ou un accompagnement pèse lourd pour ce qu'il apporte, ou, quand elle veut perdre du poids ou prendre du muscle, un échange lui apporte nettement plus de protéines.

Trois gestes, pas d'autres:
- resize: réduire une ligne. quantity est la nouvelle quantité, dans l'unité de la ligne, plus petite que l'actuelle.
- remove: retirer une ligne entière.
- swap: remplacer une ligne par une de ses alternatives. name recopie le nom de l'alternative à l'identique.
Les champs qui ne servent pas au geste restent à 0 ou vides.

Au plus trois propositions, la plus utile d'abord, jamais deux fois la même ligne. Ne vide pas le plat principal: la moitié de la sauce, pas la moitié de l'assiette.

Chaque texte est une phrase courte, tutoyée et concrète. Pas de chiffre de calories, l'application les affiche elle-même. Pas de morale, pas de culpabilité: c'est une idée, elle décide.`;

function lineOf({ alternatives, name, portion }: TipBrief['lines'][number], index: number): string {
  const others = Arr.join(
    Arr.map(alternatives, (other) => `${other.name} (${other.kcal} kcal, ${Math.round(other.proteinG)} g de protéines)`),
    '; ',
  );
  const { kcal, proteinG, quantity, unit } = portion;
  return `${index + 1}. ${name}, ${quantity} ${unit}: ${kcal} kcal, ${Math.round(proteinG)} g de protéines${others === '' ? '' : `\n   alternatives: ${others}`}`;
}

export function tipsMessage({ day, goal, lines, title, totalKcal }: TipBrief): string {
  const macros = Arr.map(
    [
      { label: 'protéines', ...day.protein },
      { label: 'glucides', ...day.carb },
      { label: 'lipides', ...day.fat },
    ],
    ({ consumedG, label, targetG }) => `${label} ${Math.round(consumedG)}/${Math.round(targetG)} g`,
  );
  return `Objectif: ${GOAL_LABEL[goal]}
Budget du jour: ${day.budgetKcal} kcal
Mangé aujourd'hui, ce repas compris: ${day.consumedKcal} kcal
Reste: ${day.budgetKcal - day.consumedKcal} kcal
Macros du jour, ce repas compris: ${Arr.join(macros, ', ')}

Le repas: ${title}, ${totalKcal} kcal
${Arr.join(Arr.map(lines, lineOf), '\n')}`;
}
