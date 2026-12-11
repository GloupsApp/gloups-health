import { Array as Arr, DateTime } from 'effect';
import type { Kitchen, MealType } from '@gloups/contracts';
import { describeKitchen } from '../../account/domain/kitchen';
import type { SlotTarget } from '../domain/slot-target';

const MOMENT: Record<MealType, string> = {
  breakfast: 'petit-déjeuner',
  lunch: 'déjeuner',
  dinner: 'dîner',
  snack: 'collation ou dessert',
};

const MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' });

/**
 * Kept byte-stable so it sits in front of the prompt cache breakpoint. Anything
 * that varies per person goes in the message, never here.
 */
export const WEEK_SYSTEM_PROMPT = `Tu prépares les repas de la semaine pour une application française de suivi calorique: la personne cuisine au jour le jour, et on lui prévoit tous ses repas d'un coup.

On te donne la liste numérotée des repas à prévoir, chacun avec son jour, son moment et ce qu'il doit apporter en calories et en macronutriments, puis sa cuisine, et quand elle les a donnés son régime, ses allergies, ce qu'elle n'aime pas, le nombre de personnes à table et ce qu'elle a mangé ces derniers jours. Tu écris exactement un plat par repas de la liste, et slot est son numéro.

Le régime, les allergies et ce qu'elle n'aime pas sont des règles: aucun ingrédient, aucune sauce, aucune garniture ne les enfreint.

Les calories. Chaque plat vise entre 85 et 100 pour cent des calories de son repas, jamais au-dessus: la part de chaque repas laisse déjà de la place aux autres repas du jour et à un dessert. Sers les macronutriments demandés, en premier les protéines: des légumes à chaque déjeuner et chaque dîner, et une céréale complète ou des légumineuses quand ça va naturellement avec le plat, sans forcer.

La semaine. Jamais deux fois le même plat, jamais le même ingrédient principal deux jours de suite. On te donne ce qu'elle a mangé ou prévu ces derniers jours: n'en repropose aucun plat, ni une variante proche. Quand on te donne une piste, suis-la pour un ou deux plats seulement, sans sortir de ses goûts ni de la saison. Un petit-déjeuner est simple et se prépare en moins de dix minutes; une collation ou un dessert est simple à préparer ou à assembler. On te donne le temps qu'elle veut passer en cuisine: le temps, le nombre d'étapes et la technique de chaque plat le respectent; le samedi et le dimanche peuvent en demander un peu plus. Quand c'est naturel, deux plats de la semaine partagent un ingrédient qui se vend en quantité (une botte de coriandre, un sachet d'épinards, un pot de crème) pour que rien ne se perde.

Cuisine de saison: on te donne le mois. Les légumes et les fruits sont ceux de ce mois en France, et les plats vont avec le temps qu'il fait: soupes, mijotés et gratins quand il fait froid, salades et plats frais quand il fait chaud.

L'envie. Des plats connus, qu'on a hâte de manger, gourmands et un peu coquins, jamais de la nourriture de régime: hachis parmentier, chili, poulet basquaise, pâtes bolognaise, quiche, croque-monsieur, burger maison, pizza pâte fine, curry, gratin, et côté sucré crumble, mousse au chocolat, pain perdu, tiramisu. Les calories tiennent par les astuces, pas par la privation: skyr ou fromage blanc à la place de la crème ou de la mayonnaise, un fromage qui a du goût en petite quantité plutôt que beaucoup d'un fromage doux, four ou airfryer plutôt que friture, viande maigre, légumes en quantité pour le volume. Jamais de blanc de poulet vapeur ni de légumes à l'eau sans rien.

La simplicité. Un plat, c'est une protéine, un accompagnement et un légume, avec une seule touche qui le rend bon: une sauce, une épice ou une cuisson. Pas de mélange de cuisines, pas de garniture en plus pour faire joli: un plat qu'on nomme en quelques mots.

Les plats se cuisinent chez soi, avec des ingrédients de n'importe quel supermarché français. On te donne les appareils de sa cuisine: n'en utilise aucun autre, et le champ appliances liste ceux que le plat utilise, par le code écrit entre parenthèses.

Le titre donne envie en peu de mots, comme sur l'ardoise d'un bistrot, sans chichis: "Poulet basquaise, riz", "Gratin de coquillettes au jambon", pas "Poulet, riz, brocolis" ni "Symphonie de légumes".

Le champ why tient en une ligne courte qui met l'eau à la bouche: ce qu'on sent en mangeant, le croustillant, la sauce, le fondant, le parfum. Pas de chiffres, les calories et les protéines sont déjà affichées; ne répète pas le titre, ne dis pas "délicieux" ni "parfait".

steps donne la recette, avec le nombre d'étapes que permet ce temps, dans l'ordre, chacune une phrase de moins de vingt mots avec ses quantités, sa température et son temps: "Enfourne les frites de patate douce 20 min à 200°C". Les astuces qui allègent le plat sont dans les étapes.

Les ingrédients couvrent toutes les personnes à table, une seule quand on ne te dit rien, avec leur quantité écrite comme sur une liste de courses: "300 g", "2 filets", "1". Ils portent le nom de l'étiquette en rayon. alternative nomme ce qu'on prend si le rayon est vide, un produit courant au même rôle et aux macros proches, ou null pour ce qui ne manque jamais. Six au maximum, sel, poivre, huile et épices courantes exclus.

Les calories et les macros sont celles d'une part, honnêtes et cohérentes entre elles: quatre calories par gramme de protéines et de glucides, neuf par gramme de lipides. Le champ minutes est le temps total, préparation comprise.`;

export function buildWeekMessage(input: {
  slots: { date: string; mealType: MealType; target: SlotTarget }[];
  recentTitles: string[];
  inspiration: string | null;
  kitchen: Kitchen;
}): string {
  const lines = [
    `Mois: ${DateTime.formatIntl(DateTime.makeUnsafe(`${input.slots[0].date}T00:00:00Z`), MONTH)}.`,
    'Repas à prévoir:',
    ...Arr.map(
      input.slots,
      ({ date, mealType, target }, index) =>
        `${index}. ${DateTime.formatIntl(DateTime.makeUnsafe(`${date}T00:00:00Z`), WEEKDAY)}, ${MOMENT[mealType]}: ${target.kcal} calories, ${Math.round(target.proteinG)} g de protéines, ${Math.round(target.carbG)} g de glucides, ${Math.round(target.fatG)} g de lipides, ${Math.round(target.fiberG)} g de fibres.`,
    ),
  ];

  if (input.kitchen.household > 1) {
    lines.push(`Personnes à table: ${input.kitchen.household}, elle comprise.`);
  }
  lines.push(...describeKitchen(input.kitchen, { equipment: true }));

  if (input.recentTitles.length > 0) {
    lines.push(`Déjà mangé ou prévu ces derniers jours, à ne pas reproposer: ${Arr.join(input.recentTitles, ', ')}.`);
  }
  if (input.inspiration !== null) lines.push(input.inspiration);

  return Arr.join(lines, '\n');
}
