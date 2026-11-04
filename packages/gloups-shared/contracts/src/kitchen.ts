import { z } from 'zod';

/** What a kitchen can cook with. Recipes only ever call for what is ticked here. */
export const applianceSchema = z.enum([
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

export const dietSchema = z.enum([
  'omnivore',
  'flexitarian',
  'pescatarian',
  'vegetarian',
  'vegan',
  'halal',
]);

/** The fourteen allergens EU labelling names, plus lactose, which is an intolerance and not an allergy. */
export const allergySchema = z.enum([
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
export const cookingLevelSchema = z.enum(['express', 'easy', 'keen']);

/** Everything a recipe must respect before it is worth proposing. */
export const kitchenSchema = z.object({
  equipment: z.array(applianceSchema).max(9),
  /** How many eat at the table, so quantities cover everyone and calories stay one share. */
  household: z.number().int().min(1).max(8),
  diet: dietSchema,
  allergies: z.array(allergySchema).max(15),
  /** In the person's words: "coriandre, champignons". */
  dislikes: z.string().max(200),
  /** What is always at home and never goes on the list: "riz", "huile d'olive". */
  pantry: z.array(z.string().trim().min(1).max(40)).max(80).default([]),
  cookingLevel: cookingLevelSchema.default('easy'),
  /** Now and then a dish from elsewhere, rather than only the classics. */
  novelty: z.boolean().default(false),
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

export type Appliance = z.infer<typeof applianceSchema>;
export type Diet = z.infer<typeof dietSchema>;
export type Allergy = z.infer<typeof allergySchema>;
export type Kitchen = z.infer<typeof kitchenSchema>;
export type CookingLevel = z.infer<typeof cookingLevelSchema>;
