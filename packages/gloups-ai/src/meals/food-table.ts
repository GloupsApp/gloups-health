import type { Estimation, EstimationItem } from '@gloups/domain/Ai/Estimation';
import { list, text } from '@gloups/domain/Ai/limits';
import type { Language } from '@gloups/domain/rules/language';
import { COUNTED_CONFIDENCE } from '@gloups/domain/rules/meal';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { dual, pipe } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import ciqual from '../../data/ciqual.json';
import { defineTool, type ModelTool } from '../engine/tool-schema.ts';
import type { PhotoEstimation, PhotoItem } from './shape.ts';

/**
 * The ANSES Ciqual table, per hundred grams. The model says what is on the
 * plate and how much of it; this says what that weighs in calories, which is
 * a thing to look up rather than to remember.
 */
export interface TableFood {
  readonly code: number;
  readonly name: string;
  /** The table's own English name. */
  readonly nameEn: string;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
  readonly alcoholG: number;
}

/** Accents and case out, so "féta émiettée" finds "Feta". */
const wordsOf = (name: string): readonly string[] =>
  pipe(
    name,
    Str.normalize('NFD'),
    Str.replace(/[\u0300-\u036f]/g, ''),
    Str.toLowerCase,
    Str.split(/[^a-z0-9]+/),
    Arr.filter((word) => word.length >= 2),
  );

interface Entry {
  readonly food: TableFood;
  readonly name: string;
  readonly words: readonly string[];
}

const indexed = (nameOf: (food: TableFood) => string): readonly Entry[] =>
  Arr.map(ciqual, (food: TableFood) => ({ food, name: nameOf(food), words: wordsOf(nameOf(food)) }));

const byLanguage = new Map<Language, readonly Entry[]>();

/** The names of one language, split into words the first time they are searched. */
function entriesIn(language: Language): readonly Entry[] {
  const known = byLanguage.get(language);
  if (known !== undefined) return known;
  const entries = indexed(language === 'fr' ? ({ name }) => name : ({ nameEn }) => nameEn);
  byLanguage.set(language, entries);
  return entries;
}

const BY_CODE: ReadonlyMap<number, TableFood> = new Map(Arr.map(ciqual, (food: TableFood) => [food.code, food] as const));

/** Enough to choose, little enough to read. */
const MOST = 4;

interface Match {
  readonly entry: Entry;
  /** How many of the asked words it holds, or the start of one. */
  readonly hits: number;
  /** How many it holds as they are. */
  readonly whole: number;
  /** Whether its name opens with one. */
  readonly leads: boolean;
}

const byHits = Order.mapInput(Order.flip(Order.Number), (match: Match) => match.hits);
const byWhole = Order.mapInput(Order.flip(Order.Number), (match: Match) => match.whole);
const byLead = Order.mapInput(Order.flip(Order.Boolean), (match: Match) => match.leads);
const byLength = Order.mapInput(Order.Number, (match: Match) => match.entry.name.length);

/**
 * In the English names a whole word counts for more than the start of one, and
 * a name that opens with an asked word is that food rather than a dish made
 * with it: "butter" wants "Butter, 80% fat" before "Cocoa butter". With the
 * French order the model asked again in English, one more round-trip. The French
 * order is left as it was measured.
 */
const RANKS: Record<Language, Order.Order<Match>> = {
  fr: Order.combineAll([byHits, byLength]),
  en: Order.combineAll([byHits, byWhole, byLead, byLength]),
};

function matchOf(entry: Entry, asked: readonly string[]): Match {
  const whole = Arr.filter(asked, (word) => entry.words.includes(word)).length;
  const hits = Arr.filter(asked, (word) =>
    Arr.some(entry.words, (one) => Str.startsWith(one, word) || Str.startsWith(word, one)),
  ).length;
  return { entry, hits, whole, leads: asked.includes(entry.words[0] ?? '') };
}

function closest(asked: readonly string[], language: Language): readonly TableFood[] {
  const matches = Arr.filter(
    Arr.map(entriesIn(language), (entry) => matchOf(entry, asked)),
    ({ hits }) => hits > 0,
  );
  return Arr.map(Arr.take(Arr.sort(matches, RANKS[language]), MOST), ({ entry }) => entry.food);
}

/**
 * Words an English name carries around a food without naming it. They would
 * otherwise match the start of any word: "in" finds "instant", "of" finds
 * "offal".
 */
const ENGLISH_FILLERS = new Set(['an', 'and', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/**
 * The closest names to what was asked, most of the asked words first, the
 * shortest name among equals: "Riz blanc, cuit" before "Riz blanc, cuit, à
 * la cantonaise" when both match every word.
 *
 * In English, the table's English names are searched, and its French ones when
 * none of them is close: the model can still write "feta" or "ratatouille".
 */
export const searchFoods: {
  (language: Language): (query: string) => readonly TableFood[];
  (query: string, language: Language): readonly TableFood[];
} = dual(2, (query: string, language: Language): readonly TableFood[] => {
  if (language === 'fr') return closest(wordsOf(query), 'fr');
  const asked = Arr.filter(wordsOf(query), (word) => !ENGLISH_FILLERS.has(word));
  const found = closest(asked, 'en');
  return Arr.isReadonlyArrayNonEmpty(found) ? found : closest(asked, 'fr');
});

const NOTHING: Record<Language, string> = { fr: 'rien de proche dans Ciqual', en: 'nothing close in Ciqual' };

const lineOf: Record<Language, (food: TableFood) => string> = {
  fr: (food) =>
    `  - code ${food.code}: ${food.name} (${food.kcal} kcal, ` +
    `${food.proteinG} g prot, ${food.carbG} g gluc, ${food.fatG} g lip, ${food.fiberG} g fibres pour 100 g)`,
  en: (food) =>
    `  - code ${food.code}: ${food.nameEn} (${food.kcal} kcal, ` +
    `${food.proteinG} g protein, ${food.carbG} g carbs, ${food.fatG} g fat, ${food.fiberG} g fiber per 100 g)`,
};

const describeFoods = (queries: readonly string[], language: Language): string =>
  Arr.join(
    Arr.map(queries, (query) => {
      const found = searchFoods(query, language);
      return Arr.isReadonlyArrayNonEmpty(found)
        ? `${query}:\n${Arr.join(Arr.map(found, lineOf[language]), '\n')}`
        : `${query}: ${NOTHING[language]}`;
    }),
    '\n',
  );

const DESCRIPTIONS: Record<Language, string> = {
  fr:
    "Cherche des aliments dans la table de composition Ciqual de l'ANSES. Donne en un seul appel " +
    'le nom simple de chaque aliment de l\'assiette, en français, avec sa cuisson: "riz blanc cuit", ' +
    '"patate douce cuite", "huile d\'olive", "feta". Renvoie pour chacun quelques entrées avec leur ' +
    'code et leurs valeurs pour 100 g.',
  en:
    "Looks foods up in ANSES's Ciqual food composition table. In a single call, give the plain name " +
    'of each food on the plate, in English, with how it is cooked: "cooked rice", "cooked sweet potato", ' +
    '"olive oil", "feta". Returns a few entries for each, with their code and values per 100 g.',
};

/** What the model may look up on the way to its answer, in the person's language. */
export const foodTable = (language: Language): ModelTool =>
  defineTool({
    name: 'ciqual',
    description: DESCRIPTIONS[language],
    input: Schema.Struct({ names: list(text(1, 60), { min: 1, max: 20 }) }),
    run: ({ names }) => Effect.sync(() => describeFoods(names, language)),
  });

const round1 = (value: number): number => Num.round(value, 1);

const isComplete = ({ alcoholG, carbG, fatG, fiberG, kcal, proteinG }: PhotoItem): boolean =>
  Arr.every([kcal, proteinG, carbG, fatG, fiberG, alcoholG], (figure) => figure !== null);

/** Shown as a doubt to settle. */
const doubted = ({ confidence }: PhotoItem): number => Math.min(confidence, COUNTED_CONFIDENCE / 2);

/** One line of an estimation, so a food streams with its table values already in place. */
export function groundItem(item: PhotoItem, ...[language]: [language: Language]): EstimationItem {
  const complete = isComplete(item);
  const matched = item.ciqualCode !== null && item.grams > 0;
  const known = matched ? BY_CODE.get(item.ciqualCode) : undefined;
  // A code the model made up, and no figure of its own: the food nearest to its name is closer than nothing.
  const food = known ?? (complete || item.grams <= 0 ? undefined : searchFoods(item.name, language)[0]);

  if (food !== undefined && food.kcal > 0) {
    const share = item.grams / 100;
    return {
      ...item,
      ciqualCode: food.code,
      kcal: Math.round(food.kcal * share),
      proteinG: round1(food.proteinG * share),
      carbG: round1(food.carbG * share),
      fatG: round1(food.fatG * share),
      fiberG: round1(food.fiberG * share),
      alcoholG: round1(food.alcoholG * share),
      confidence: food === known ? item.confidence : doubted(item),
    };
  }

  const { alcoholG, carbG, fatG, fiberG, kcal, proteinG } = item;
  return {
    ...item,
    // No entry, or an entry with no energy: the model's guess stands.
    ciqualCode: matched ? null : item.ciqualCode,
    kcal: kcal ?? 0,
    proteinG: proteinG ?? 0,
    carbG: carbG ?? 0,
    fatG: fatG ?? 0,
    fiberG: fiberG ?? 0,
    alcoholG: alcoholG ?? 0,
    // Figures left to a table that has none: shown as a doubt to settle, never counted as nothing.
    confidence: complete ? item.confidence : doubted(item),
  };
}

/**
 * Replaces what the model guessed with what the table says, wherever it
 * matched a line to an entry. The model still owns what is on the plate and
 * how much of it; the calories per gram are a thing to look up.
 */
export const ground = (estimation: PhotoEstimation, ...[language]: [language: Language]): Estimation => ({
  ...estimation,
  items: Arr.map(estimation.items, (item) => groundItem(item, language)),
});
