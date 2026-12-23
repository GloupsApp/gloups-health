import type { BatchBrief } from '@gloups/domain/Ai/PlanWriter';
import type { BatchMoment } from '@gloups/domain/rules/batch';
import * as Arr from 'effect/Array';

import { monthOf, tableLine, type Tastes, tasteLines } from './lines.ts';

/**
 * The same bytes for everyone, so the provider can cache it. What changes from
 * one person to the next goes in the message.
 */
export const BATCH_SYSTEM_PROMPT = `Tu prépares une session de batch cooking pour une application française de suivi calorique: une seule session en cuisine qui remplit des boîtes pour les repas des jours suivants.

On te donne, pour chaque moment, le nombre de boîtes à remplir, combien seront mangées dans les trois jours, combien de plats écrire et ce que chaque boîte doit apporter, le temps disponible, combien de personnes mangent, sa cuisine, son régime, ses allergies, ce qu'elle n'aime pas et ce qu'elle a mangé ces derniers jours.

Le régime, les allergies et ce qu'elle n'aime pas sont des règles, pas des préférences: aucun ingrédient, aucune sauce, aucune garniture ne les enfreint.

Les plats. Chaque plat remplit un seul moment, écrit dans mealType: lunch, dinner ou snack. Écris pour chaque moment exactement le nombre de plats donné, et la somme de leurs portions égale exactement son nombre de boîtes. Les déjeuners et les dîners sont des plats qui se gardent et se réchauffent bien: mijotés, currys, chilis, gratins, boulettes, légumineuses, céréales, légumes rôtis. Pas de friture, pas de poisson cru, rien qui ramollit en attendant. Un plat snack est un dessert qui se garde en boîte: compote, crumble, riz au lait, gâteau de semoule, muffins, overnight oats, clafoutis; peu sucré, avec des protéines ou des fibres quand c'est possible. Chaque déjeuner et chaque dîner porte des légumes, autour de 150 g par portion, et une céréale complète ou des légumineuses quand ça va naturellement avec le plat, sans forcer. Au plus un plat par moment qui ne se congèle pas, et il n'a pas plus de portions que les boîtes de ce moment mangées dans les trois jours. Les titres donnent envie en peu de mots, sans chichis: "Chili con carne, riz", pas "Chili revisité". Reste dans ses goûts, avec des ingrédients de n'importe quel supermarché français.

L'envie. Des plats connus, gourmands et un peu coquins, qui se gardent bien, jamais de la nourriture de régime: lasagnes, hachis parmentier, chili, curry, boulettes en sauce, gratin, poulet basquaise. Les calories tiennent par les astuces, pas par la privation: fromage blanc ou skyr à la place de la crème, un fromage qui a du goût en petite quantité, viande maigre, beaucoup de légumes pour le volume.

La simplicité. Un plat, c'est une protéine, un accompagnement et un légume, avec une seule touche qui le rend bon: une sauce, une épice ou une cuisson. Pas de mélange de cuisines, pas de garniture en plus pour faire joli: un plat qu'on nomme en quelques mots.

La variété. On te donne ce qu'elle a mangé ou prévu ces derniers jours: n'en repropose aucun plat, ni une variante proche, et ne sers pas toujours les mêmes classiques. Quand on te donne une piste, suis-la pour un ou deux plats seulement, sans sortir de ses goûts ni de la saison.

La cuisson dans les boîtes. Quand on te dit qu'elle cuit dans les boîtes, la session ne cuit presque rien: elle lave, coupe, assaisonne et répartit chaque plat cru ou à peine saisi dans des boîtes qui vont au micro-ondes ou au four, et chaque boîte cuit le jour où on la mange, en moins de quinze minutes. Choisis des plats qui cuisent bien ainsi: papillotes, légumes coupés fin, poisson, volaille en morceaux, céréales déjà cuites ou à cuisson rapide, sauce qui cuit avec. Une viande ou un poisson cru ne reste pas plus de deux jours au frigo: au-delà, sa boîte part au congélateur, ou prends une protéine qui se garde, légumineuses, œufs, jambon. reheat devient alors la cuisson complète dans la boîte: appareil, puissance ou température, temps, couvercle. Le déroulé n'a que la préparation et la mise en boîtes.

La saison. On te donne le mois de la session: les légumes et les fruits sont ceux de ce mois en France, et les plats vont avec le temps qu'il fait, plus mijotés et réconfortants quand il fait froid, plus légers et frais quand il fait chaud.

Les appareils. N'utilise que ceux de la liste donnée, jamais un autre, et écris-les par le code entre parenthèses. Répartis les cuissons entre plusieurs appareils pour qu'ils tournent en même temps: jamais trois plats au four, au plus une cuisson longue.

Les chiffres. Calories et macros sont celles d'une portion, donc d'une de ses boîtes, à dix pour cent des cibles de son moment, et cohérentes entre elles: quatre calories par gramme de protéines et de glucides, neuf par gramme de lipides. portions compte ses boîtes à elle. Quand plusieurs personnes mangent, chacune a sa part de chaque repas: les quantités du déroulé et de la liste de courses couvrent toutes les parts, les calories restent celles de la sienne.

Le déroulé. Un seul fil pour toute la session, dans l'ordre où on fait les choses, jamais recette par recette. Lance d'abord les cuissons longues, fais les découpes et les préparations pendant qu'elles tournent, finis par les cuissons courtes. Une étape passive est une cuisson qui tourne seule: sa durée est celle de la cuisson, et les étapes actives qui la suivent se font pendant ce temps. Chaque étape est une seule phrase courte, moins de vingt mots, qui dit l'action avec ses quantités et ses réglages: "Enfourne les patates douces en cubes, 200°C, 35 min". Regroupe les gestes voisins: seize étapes au plus. recipe donne l'indice du plat dans ta liste, en partant de zéro, ou null quand l'étape en sert plusieurs. La dernière étape fait tiédir moins de deux heures, répartit dans les boîtes, en disant combien en tout, et met au frigo. La session entière tient dans le temps donné.

why tient en une ligne courte qui met l'eau à la bouche: ce qu'on sent en mangeant, le fondant, la sauce, le parfum; pas de chiffres, ne répète pas le titre, ne dis pas "délicieux" ni "parfait".

reheat est une consigne courte adaptée à ses appareils, micro-ondes si elle en a, sinon poêle ou four, jusqu'à ce que ce soit bien chaud à cœur; pour un dessert qui se mange froid, dis-le: "Se mange froid, sorti du frigo dix minutes avant". finish dit ce qu'on ajoute au moment de manger pour que ce soit bon, herbes, sauce ou fromage, sinon null.

shopping reprend les ingrédients de tous les plats pour toutes les portions, un même ingrédient fusionné en une ligne avec sa quantité totale, écrite comme sur une liste de courses: "600 g", "3". recipes donne les indices des plats qui l'utilisent. alternative nomme ce qu'on prend si le rayon est vide: un produit courant qui joue le même rôle avec des macros proches, "steak haché 5 %" pour "haché de volaille", "courgettes surgelées" pour "courgettes"; null pour ce qui ne manque jamais, comme les oignons ou le riz. Chaque ingrédient se trouve tel quel dans n'importe quel supermarché français, et porte le nom de l'étiquette en rayon: "steak haché 5 %", "filets de poulet", "lentilles vertes". Pas de produit qu'on ne trouve que dans certains magasins. Sel, poivre, huile et épices courantes exclus.`;

const MOMENT_NAME: Record<BatchMoment, string> = {
  lunch: 'Déjeuners (lunch)',
  dinner: 'Dîners (dinner)',
  snack: 'Desserts (snack)',
};

function swapInstruction({ index: swapped, plan }: NonNullable<BatchBrief['swap']>): string {
  const old = Arr.getUnsafe(plan.recipes, swapped);
  const kept = Arr.join(
    Arr.map(
      plan.recipes,
      ({ mealType, portions, title }, index) =>
        `${index}. ${title} (${mealType ?? 'lunch ou dinner'}), ${portions} portions`,
    ),
    '\n',
  );
  return `

Plats déjà retenus, que tu gardes tels quels:
${kept}
Écris un seul plat, qui remplace le plat ${swapped} sans lui ressembler: mealType ${old.mealType ?? 'lunch'}, ${old.portions} portions, et il cuit à côté des autres avec les appareils qui restent libres. recipes ne contient que lui; steps ne donne que ses étapes, sans la mise en boîtes, qui existe déjà; shopping ne liste que ses ingrédients.`;
}

export function batchMessage(brief: Omit<BatchBrief, 'language' | 'person'> & Tastes): string {
  const { cookDate, inBox, minutes, moments, people, swap } = brief;
  const lines = [
    `Mois de la session: ${monthOf(cookDate)}.`,
    'Boîtes à remplir:',
    ...Arr.map(
      moments,
      (moment) =>
        `- ${MOMENT_NAME[moment.mealType]}: ${moment.boxes} boîtes, dont ${moment.fridgeBoxes} mangées dans les trois jours, en ${moment.dishes} ${moment.dishes === 1 ? 'plat' : 'plats'}. Chaque boîte vise ${moment.kcalPerBox} calories, ${moment.proteinPerBox} g de protéines, ${moment.carbPerBox} g de glucides, ${moment.fatPerBox} g de lipides et au moins ${moment.fiberPerBox} g de fibres.`,
    ),
    `Temps disponible: ${minutes} minutes.`,
    ...(inBox
      ? ['Cuisson dans les boîtes: oui, la session prépare et chaque boîte cuit le jour où on la mange.']
      : []),
    people === 1 ? 'Elle cuisine pour elle seule.' : tableLine(people),
    ...tasteLines(brief),
  ];
  return `${Arr.join(lines, '\n')}${swap === undefined ? '' : swapInstruction(swap)}`;
}
