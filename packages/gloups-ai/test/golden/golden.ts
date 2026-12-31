/** The shape of a golden case, and how to read the requests kept for it. */
import { BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Schema } from 'effect';

export type Language = 'en' | 'fr';

/** The ten things the model is asked for, as spending is counted. */
export const PURPOSES = [
  'text',
  'photo',
  'correction',
  'coach',
  'tips',
  'ideas',
  'week',
  'batch',
  'batch-swap',
  'macros',
] as const;
export type Purpose = (typeof PURPOSES)[number];

type MealType = 'breakfast' | 'dinner' | 'lunch' | 'snack';
type Goal = 'gain' | 'lose' | 'maintain';
/** One of today's contracts, encoded, with instants in milliseconds. The capture decodes it with its schema. */
type Encoded = Readonly<Record<string, unknown>>;

interface Figures {
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

/** What someone taught the app: rows of the journal, not text. */
export interface GoldenRecord {
  readonly timeZone: string;
  readonly corrections: readonly string[];
  readonly meals: readonly {
    readonly title: string;
    readonly items: readonly (Figures & { readonly name: string; readonly quantity: number; readonly unit: string })[];
  }[];
  readonly fixes: readonly {
    readonly name: string;
    readonly unit: string;
    readonly saidQuantity: number;
    readonly realQuantity: number;
  }[];
}

export interface GoldenKitchen {
  readonly equipment: readonly string[];
  readonly household: number;
  readonly diet: string;
  readonly allergies: readonly string[];
  readonly dislikes: string;
  readonly pantry: readonly string[];
  readonly cookingLevel: string;
  readonly novelty: boolean;
}

export interface TextInput {
  readonly text: string;
  readonly eatenAt: number;
  readonly record: GoldenRecord;
}

export interface PhotoInput {
  /** In base64. */
  readonly image: string;
  readonly mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  readonly eatenAt: number;
  readonly note?: string;
  readonly depth?: { readonly distanceCm: number; readonly frameWidthCm: number };
  readonly record: GoldenRecord;
}

export interface CorrectionInput {
  readonly previous: Encoded & { readonly title: string; readonly mealType: MealType; readonly items: readonly object[] };
  readonly correction: string;
  readonly eatenAt: number;
  readonly timeZone: string;
  /** In base64, always a JPEG. */
  readonly image?: string;
}

export interface WeighIn {
  readonly measuredAt: number;
  readonly kg: number;
}

export interface TouchedMeal {
  readonly id: string;
  readonly title: string;
  readonly totalKcal: number;
}

export interface CoachInput {
  readonly question: string;
  readonly now: number;
  readonly goal: Goal;
  readonly day: Encoded;
  readonly progress: Encoded;
  /** Oldest first. */
  readonly weighIns: readonly WeighIn[];
  readonly kitchen: GoldenKitchen;
  readonly lever: Encoded | null;
  readonly skippedMoments: readonly MealType[];
  readonly expecting: boolean;
  readonly record: GoldenRecord;
  /** Newest first. */
  readonly thread: readonly {
    readonly role: 'assistant' | 'user';
    readonly content: string;
    readonly meals: readonly (TouchedMeal & { readonly action: 'fixed' | 'logged' | 'removed' })[];
  }[];
}

interface Line {
  readonly id: string;
  readonly name: string;
  readonly quantity: number;
  readonly unit: string;
  readonly kcal: number;
  readonly proteinG: number;
  readonly hidden: boolean;
  readonly alternatives: readonly (Figures & { readonly name: string; readonly alcoholG: number })[];
}

export interface TipsInput {
  readonly meal: { readonly title: string; readonly totalKcal: number; readonly eatenAt: number; readonly goal: Goal };
  readonly lines: readonly Line[];
  readonly day: Encoded;
}

interface Target extends Figures {
  readonly remainingKcal: number;
}

export interface IdeasInput {
  readonly date: string;
  readonly mealType: MealType;
  readonly target: Target;
  readonly kitchen: GoldenKitchen;
  readonly recentTitles: readonly string[];
}

export interface WeekInput {
  readonly slots: readonly { readonly date: string; readonly mealType: MealType; readonly target: Target }[];
  readonly kitchen: GoldenKitchen;
  readonly recentTitles: readonly string[];
}

export interface BatchInput {
  readonly cookDate: string;
  readonly moments: readonly {
    readonly mealType: 'dinner' | 'lunch' | 'snack';
    readonly boxes: number;
    readonly fridgeBoxes: number;
    readonly dishes: number;
    readonly kcalPerBox: number;
    readonly proteinPerBox: number;
    readonly carbPerBox: number;
    readonly fatPerBox: number;
    readonly fiberPerBox: number;
  }[];
  readonly minutes: number;
  readonly people: number;
  readonly inBox: boolean;
  readonly kitchen: GoldenKitchen;
  readonly recentTitles: readonly string[];
  readonly swap?: { readonly index: number; readonly plan: Encoded };
}

export interface MacrosInput {
  readonly product: {
    readonly barcode: string;
    readonly name: string;
    readonly brand: string | null;
    readonly kcalPer100: number;
    readonly proteinPer100: number;
    readonly carbPer100: number;
    readonly fatPer100: number;
    readonly fiberPer100: number;
    readonly ingredients: string | null;
  };
  readonly missing: readonly string[];
}

/** What the journal answered a coach's tool that acts on it or reads it. */
export type ActionResult =
  | { readonly meal: TouchedMeal }
  | { readonly refused: 'failed' | 'meal_not_found' | 'no_food' | 'quota_exhausted' }
  | { readonly days: readonly Encoded[] }
  | { readonly weighIns: readonly WeighIn[] };

/** What the provider said to one request: its last words, or a tool to call. */
export type GoldenAnswer =
  | { readonly text: string }
  | {
      /** Words said in the same breath, ahead of the call. */
      readonly before?: string;
      readonly tool: { readonly id: string; readonly name: string; readonly input: object };
      readonly result?: ActionResult;
    };

interface Case<Call extends string, Input> {
  readonly name: string;
  readonly purpose: Purpose;
  readonly call: Call;
  readonly input: Input;
  /** One for each request, in order. */
  readonly answers: readonly GoldenAnswer[];
}

export type GoldenCase =
  | Case<'foods' | 'text', TextInput>
  | Case<'photo', PhotoInput>
  | Case<'correction', CorrectionInput>
  | Case<'coach', CoachInput>
  | Case<'tips', TipsInput>
  | Case<'ideas', IdeasInput>
  | Case<'week', WeekInput>
  | Case<'batch', BatchInput>
  | Case<'macros', MacrosInput>;

/** The languages a case is asked in: a label is always completed in French, for the catalogue everyone shares. */
export const languagesOf = (golden: GoldenCase): readonly Language[] =>
  golden.call === 'macros' ? ['fr'] : ['fr', 'en'];

/** The request bodies of one case, as text, in order. */
export const Requests = Schema.fromJsonString(Schema.Array(Schema.String), { space: 2 });

/** Where they are kept, one file for each case and language. */
export const requestsFolder = `${import.meta.dir}/requests/`;

/** The bytes the provider received for a case, one text for each request. */
export const goldenRequests = Effect.fn('goldenRequests')(
  function* (id: `${string}.${Language}`) {
    const fs = yield* FileSystem.FileSystem;
    const file = yield* fs.readFileString(`${requestsFolder}${id}.json`);
    return yield* Schema.decodeEffect(Requests)(file);
  },
  Effect.provide(BunServices.layer),
);
