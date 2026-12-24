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

/** The most things a pantry holds. */
export const MAX_PANTRY = 80;

const tidied = (words: readonly string[]) => Arr.map(words, (word) => Str.toLowerCase(Str.trim(word)));

/** What is always at home, each thing once and in lower case: "riz", "huile d'olive". */
export function normalizePantry(pantry: readonly string[]): string[] {
  return [...new Set(tidied(pantry))];
}

/** A pantry with some things more and some less. One that is full keeps what it was told last. */
export function changedPantry({ add, pantry, remove }: {
  readonly pantry: readonly string[];
  readonly add: readonly string[];
  readonly remove: readonly string[];
}): string[] {
  const left = Arr.difference(tidied(pantry), tidied(remove));
  return Arr.takeRight(normalizePantry([...left, ...add]), MAX_PANTRY);
}

const toggled = <S extends Schema.Constraint>(one: S) => {
  const some = Schema.Array(one).check(Schema.isMaxLength(15));
  return Schema.Struct({ add: some, remove: some });
};

/**
 * What someone changes of their kitchen, and nothing of the rest: sent whole
 * from a phone that had not caught up, it would take back an allergy said on
 * another. It is what a command takes, so it has limits.
 */
export const KitchenChange = Schema.Struct({
  household: Schema.optionalKey(Kitchen.fields.household.check(Schema.isBetween({ minimum: 1, maximum: 8 }))),
  diet: Schema.optionalKey(Kitchen.fields.diet),
  dislikes: Schema.optionalKey(Kitchen.fields.dislikes.check(Schema.isMaxLength(200))),
  cookingLevel: Schema.optionalKey(Kitchen.fields.cookingLevel),
  novelty: Schema.optionalKey(Kitchen.fields.novelty),
  equipment: Appliance.pipe(toggled, Schema.optionalKey),
  allergies: Allergy.pipe(toggled, Schema.optionalKey),
});
export type KitchenChange = typeof KitchenChange.Type;

function toggledIn<A>(
  all: readonly A[],
  change: { readonly add: readonly A[]; readonly remove: readonly A[] } | undefined,
): readonly A[] {
  return change === undefined ? all : Arr.dedupe([...Arr.difference(all, change.remove), ...change.add]);
}

/** The kitchen once that is said. */
export function changedKitchen({ change, kitchen }: {
  readonly kitchen: Kitchen;
  readonly change: KitchenChange;
}): Kitchen {
  return normalizeKitchen({
    ...kitchen,
    ...change,
    equipment: toggledIn(kitchen.equipment, change.equipment),
    allergies: toggledIn(kitchen.allergies, change.allergies),
  });
}
