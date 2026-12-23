import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

/** What a kitchen can cook with. Recipes only ever call for what is ticked here. */
export const Appliance = Schema.Literals([
  'oven',
  'hob',
  'microwave',
  'airfryer',
  'cookingRobot',
  'multicooker',
  'steamer',
  'blender',
  'slowCooker',
]);
export type Appliance = typeof Appliance.Type;

export const Diet = Schema.Literals(['omnivore', 'flexitarian', 'pescatarian', 'vegetarian', 'vegan', 'halal']);
export type Diet = typeof Diet.Type;

/** The fourteen allergens EU labelling names, plus lactose, which is an intolerance and not an allergy. */
export const Allergy = Schema.Literals([
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soy',
  'milk',
  'lactose',
  'nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
]);
export type Allergy = typeof Allergy.Type;

/** How much cooking the person wants to do: the time, the steps and the technique a recipe asks for. */
export const CookingLevel = Schema.Literals(['express', 'easy', 'keen']);
export type CookingLevel = typeof CookingLevel.Type;

/** Everything a recipe must respect before it is worth proposing. */
export const Kitchen = Schema.Struct({
  equipment: Schema.Array(Appliance),
  /** How many eat at the table, so quantities cover everyone and calories stay one share. */
  household: Schema.Int,
  diet: Diet,
  allergies: Schema.Array(Allergy),
  /** In the person's words: "coriandre, champignons". */
  dislikes: Schema.String,
  cookingLevel: CookingLevel,
  /** Now and then a dish from elsewhere, rather than only the classics. */
  novelty: Schema.Boolean,
});
export type Kitchen = typeof Kitchen.Type;

/** What most French kitchens have, ticked before anyone is asked. */
export const DEFAULT_KITCHEN: Kitchen = {
  equipment: ['oven', 'hob', 'microwave'],
  household: 1,
  diet: 'omnivore',
  allergies: [],
  dislikes: '',
  cookingLevel: 'easy',
  novelty: false,
};

/** What a person's answers come to once tidied: no repeats, and no stray spaces. */
export function normalizeKitchen(kitchen: Kitchen): Kitchen {
  return {
    ...kitchen,
    equipment: [...new Set(kitchen.equipment)],
    allergies: [...new Set(kitchen.allergies)],
    dislikes: Str.trim(kitchen.dislikes),
  };
}

/** What is always at home, each thing once and in lower case: "riz", "huile d'olive". */
export function normalizePantry(pantry: readonly string[]): string[] {
  return [...new Set(Arr.map(pantry, (entry) => Str.toLowerCase(Str.trim(entry))))];
}
