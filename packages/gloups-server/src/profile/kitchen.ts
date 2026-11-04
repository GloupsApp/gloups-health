import {
  allergySchema,
  applianceSchema,
  cookingLevelSchema,
  dietSchema,
  type Allergy,
  type Appliance,
  type CookingLevel,
  type Diet,
  type Kitchen,
} from '@mioum/contracts';
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service';

/** Named as a French kitchen names them, with the code a recipe must answer with. */
export const APPLIANCE: Record<Appliance, string> = {
  oven: 'four (oven)',
  hob: 'plaques de cuisson (hob)',
  microwave: 'micro-ondes (microwave)',
  airfryer: 'airfryer (airfryer)',
  cookingRobot: 'robot cuiseur type Thermomix (cookingRobot)',
  multicooker: 'multicuiseur ou autocuiseur type Cookeo (multicooker)',
  steamer: 'cuiseur vapeur (steamer)',
  blender: 'mixeur (blender)',
  slowCooker: 'mijoteuse (slowCooker)',
};

const DIET: Record<Diet, string | null> = {
  omnivore: null,
  flexitarian: 'flexitarien: surtout végétal, viande au plus deux fois par semaine',
  pescatarian: 'pescetarien: poisson et fruits de mer oui, jamais de viande',
  vegetarian: 'végétarien: ni viande ni poisson, ni gélatine',
  vegan: 'végétalien: aucun produit animal, ni œuf, ni lait, ni miel',
  halal: "halal: jamais de porc ni d'alcool, viande halal",
};

const LEVEL: Record<CookingLevel, string> = {
  express:
    'express: chaque plat se fait en moins de quinze minutes, en quatre étapes au plus, avec des gestes simples et peu de vaisselle',
  easy: 'facile: chaque plat se fait en moins de trente minutes, en cinq étapes au plus, sans technique difficile',
  keen: "aime cuisiner: un plat peut prendre jusqu'à une heure et huit étapes, et une technique un peu plus poussée est bienvenue",
};

const ALLERGY: Record<Allergy, string> = {
  gluten: 'gluten (blé, seigle, orge, avoine non certifiée)',
  crustaceans: 'crustacés',
  eggs: 'œufs',
  fish: 'poisson',
  peanuts: 'arachides',
  soy: 'soja',
  milk: 'lait et tous les produits laitiers',
  lactose: 'lactose (fromages affinés et produits sans lactose acceptés)',
  nuts: 'fruits à coque',
  celery: 'céleri',
  mustard: 'moutarde',
  sesame: 'sésame',
  sulphites: 'sulfites',
  lupin: 'lupin',
  molluscs: 'mollusques',
};

// Columns hold plain strings: a value the contracts no longer know is dropped
// rather than trusted.
const equipmentColumn = z.array(z.string()).transform((list) =>
  list.filter((one): one is Appliance => applianceSchema.safeParse(one).success),
);
const allergyColumn = z.array(z.string()).transform((list) =>
  list.filter((one): one is Allergy => allergySchema.safeParse(one).success),
);

export async function readKitchen(prisma: PrismaService, userId: string): Promise<Kitchen> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      equipment: true,
      household: true,
      diet: true,
      allergies: true,
      dislikes: true,
      pantry: true,
      cookingLevel: true,
      novelty: true,
    },
  });
  return {
    equipment: equipmentColumn.parse(user.equipment),
    household: user.household,
    diet: dietSchema.catch('omnivore').parse(user.diet),
    allergies: allergyColumn.parse(user.allergies),
    dislikes: user.dislikes,
    pantry: user.pantry,
    cookingLevel: cookingLevelSchema.catch('easy').parse(user.cookingLevel),
    novelty: user.novelty,
  };
}

/**
 * The lines a recipe prompt needs about the table. Allergies are written as a
 * hard rule because they are one: a recipe that ignores them is not an idea.
 */
export function describeKitchen(kitchen: Kitchen, options: { equipment: boolean }): string[] {
  const lines: string[] = [];
  if (options.equipment) {
    lines.push(`Sa cuisine: ${kitchen.equipment.map((one) => APPLIANCE[one]).join(', ')}.`);
  }
  lines.push(`Temps qu'elle veut passer en cuisine: ${LEVEL[kitchen.cookingLevel]}.`);
  lines.push(
    kitchen.novelty
      ? "Elle aime découvrir: de temps en temps, un plat d'une autre cuisine."
      : "Elle préfère les classiques: des plats qu'elle connaît.",
  );
  const diet = DIET[kitchen.diet];
  if (diet !== null) lines.push(`Régime: ${diet}.`);
  if (kitchen.allergies.length > 0) {
    lines.push(
      `Allergies et intolérances, à exclure de chaque ingrédient, sauce et garniture comprises: ${kitchen.allergies
        .map((one) => ALLERGY[one])
        .join(', ')}.`,
    );
  }
  if (kitchen.dislikes.trim() !== '') lines.push(`Elle n'aime pas: ${kitchen.dislikes.trim()}.`);
  return lines;
}
