import { Array as Arr } from 'effect';

export const TIPS_SYSTEM_PROMPT = `Tu regardes un repas que la personne vient de noter dans Gloups, une application française de suivi calorique, et tu décides s'il vaut la peine de lui proposer de l'ajuster avant qu'elle le mange.

La plupart du temps, la bonne réponse est de ne rien proposer: renvoie une liste vide. Propose seulement quand un geste simple sur une ligne change vraiment sa journée: ce repas lui fait dépasser son budget ou en mange presque tout le reste, une sauce ou un accompagnement pèse lourd pour ce qu'il apporte, ou, quand elle veut perdre du poids ou prendre du muscle, un échange lui apporte nettement plus de protéines.

Trois gestes, pas d'autres:
- resize: réduire une ligne. quantity est la nouvelle quantité, dans l'unité de la ligne, plus petite que l'actuelle.
- remove: retirer une ligne entière.
- swap: remplacer une ligne par une de ses alternatives. name recopie le nom de l'alternative à l'identique.
Les champs qui ne servent pas au geste restent à 0 ou vides.

Au plus trois propositions, la plus utile d'abord, jamais deux fois la même ligne. Ne vide pas le plat principal: la moitié de la sauce, pas la moitié de l'assiette.

Chaque texte est une phrase courte, tutoyée et concrète. Pas de chiffre de calories, l'application les affiche elle-même. Pas de morale, pas de culpabilité: c'est une idée, elle décide.`;

export interface TipsMessage {
  goal: string;
  budgetKcal: number;
  consumedKcal: number;
  macros: { label: string; consumedG: number; targetG: number }[];
  title: string;
  totalKcal: number;
  lines: {
    name: string;
    quantity: number;
    unit: string;
    kcal: number;
    proteinG: number;
    alternatives: { name: string; kcal: number; proteinG: number }[];
  }[];
}

export function buildTipsMessage(input: TipsMessage): string {
  const macros = Arr.join(
    Arr.map(input.macros, (macro) => `${macro.label} ${Math.round(macro.consumedG)}/${Math.round(macro.targetG)} g`),
    ', ',
  );
  const lines = Arr.join(
    Arr.map(input.lines, (line, index) => {
      const others =
        line.alternatives.length === 0
          ? ''
          : `\n   alternatives: ${Arr.join(
              Arr.map(
                line.alternatives,
                (other) => `${other.name} (${other.kcal} kcal, ${Math.round(other.proteinG)} g de protéines)`,
              ),
              '; ',
            )}`;
      return `${index + 1}. ${line.name}, ${line.quantity} ${line.unit}: ${line.kcal} kcal, ${Math.round(line.proteinG)} g de protéines${others}`;
    }),
    '\n',
  );

  return `Objectif: ${input.goal}
Budget du jour: ${input.budgetKcal} kcal
Mangé aujourd'hui, ce repas compris: ${input.consumedKcal} kcal
Reste: ${input.budgetKcal - input.consumedKcal} kcal
Macros du jour, ce repas compris: ${macros}

Le repas: ${input.title}, ${input.totalKcal} kcal
${lines}`;
}
