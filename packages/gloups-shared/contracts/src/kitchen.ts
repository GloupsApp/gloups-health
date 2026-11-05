import * as Schema from 'effect/Schema';
import * as SchemaTransformation from 'effect/SchemaTransformation';
import { maxText, integerBetween, list, text, withDefault } from './schema';

/** What a kitchen can cook with. Recipes only ever call for what is ticked here. */
export const applianceSchema = Schema.Literals([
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

/** What most French kitchens have, ticked before anyone is asked. */
export const DEFAULT_EQUIPMENT: Appliance[] = ['oven', 'hob', 'microwave'];

export const dietSchema = Schema.Literals([
  'omnivore',
  'flexitarian',
  'pescatarian',
  'vegetarian',
  'vegan',
  'halal',
]);

/** The fourteen allergens EU labelling names, plus lactose, which is an intolerance and not an allergy. */
export const allergySchema = Schema.Literals([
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

/** How much cooking the person wants to do: the time, the steps and the technique a recipe asks for. */
export const cookingLevelSchema = Schema.Literals(['express', 'easy', 'keen']);

/** Everything a recipe must respect before it is worth proposing. */
export const kitchenSchema = Schema.Struct({
  equipment: list(applianceSchema, { max: 9 }),
  /** How many eat at the table, so quantities cover everyone and calories stay one share. */
  household: integerBetween(1, 8),
  diet: dietSchema,
  allergies: list(allergySchema, { max: 15 }),
  /** In the person's words: "coriandre, champignons". */
  dislikes: maxText(200),
  /** What is always at home and never goes on the list: "riz", "huile d'olive". */
  pantry: withDefault(list(Schema.String.pipe(Schema.decodeTo(text(1, 40), SchemaTransformation.trim())), { max: 80 }), []),
  cookingLevel: withDefault(cookingLevelSchema, 'easy'),
  /** Now and then a dish from elsewhere, rather than only the classics. */
  novelty: withDefault(Schema.Boolean, false),
});

export const DEFAULT_KITCHEN: Kitchen = {
  equipment: DEFAULT_EQUIPMENT,
  household: 1,
  diet: 'omnivore',
  allergies: [],
  dislikes: '',
  pantry: [],
  cookingLevel: 'easy',
  novelty: false,
};

export type Appliance = typeof applianceSchema.Type;
export type Diet = typeof dietSchema.Type;
export type Allergy = typeof allergySchema.Type;
export type Kitchen = typeof kitchenSchema.Type;
export type CookingLevel = typeof cookingLevelSchema.Type;
