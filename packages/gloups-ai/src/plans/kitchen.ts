import type { Allergy, Appliance, CookingLevel, Diet, Kitchen } from '@gloups/domain/rules/kitchen';
import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

/** Named as a French kitchen names them, with the code a recipe must answer with. */
const APPLIANCE: Record<Appliance, string> = {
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

/** What the plans may cook with. The coach goes without this line. */
export const appliancesLine = ({ equipment }: Kitchen): string =>
  `Sa cuisine: ${Arr.join(
    Arr.map(equipment, (one) => APPLIANCE[one]),
    ', ',
  )}.`;

/**
 * The lines a prompt needs about the table. Allergies are written as a hard
 * rule because they are one: a recipe that ignores them is not an idea.
 */
export function describeKitchen(kitchen: Kitchen): readonly string[] {
  const diet = DIET[kitchen.diet];
  const allergies = Arr.join(
    Arr.map(kitchen.allergies, (one) => ALLERGY[one]),
    ', ',
  );
  const dislikes = Str.trim(kitchen.dislikes);
  return [
    `Temps qu'elle veut passer en cuisine: ${LEVEL[kitchen.cookingLevel]}.`,
    kitchen.novelty
      ? "Elle aime découvrir: de temps en temps, un plat d'une autre cuisine."
      : "Elle préfère les classiques: des plats qu'elle connaît.",
    ...(diet === null ? [] : [`Régime: ${diet}.`]),
    ...(allergies === ''
      ? []
      : [`Allergies et intolérances, à exclure de chaque ingrédient, sauce et garniture comprises: ${allergies}.`]),
    ...(dislikes === '' ? [] : [`Elle n'aime pas: ${dislikes}.`]),
  ];
}
