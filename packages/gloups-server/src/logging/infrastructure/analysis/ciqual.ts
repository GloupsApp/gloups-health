import { Effect } from 'effect';
import ciqual from '../../../../data/ciqual.json';
import {
  COUNTED_CONFIDENCE,
  type Estimation,
  type EstimationItem,
  text,
  list,
} from '@gloups/contracts';
import type { PhotoEstimation, PhotoEstimationItem } from './schema';
import { type AgentTool, defineAgentTool } from '../../../ai/agent';
import type { Language } from '../../../shared/domain/language';

/**
 * The ANSES Ciqual table, per hundred grams. The model says what is on the
 * plate and how much of it; this says what that weighs in calories, which is
 * a thing to look up rather than to remember.
 */
export interface CiqualFood {
  code: number;
  name: string;
  /** The table's own English name. */
  nameEn: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

interface Indexed extends CiqualFood {
  tokens: string[];
  tokensEn: string[];
}

let table: Indexed[] | null = null;

/** Accents and case out, so "féta émiettée" finds "Feta". */
export function normalise(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);
}

function load(): Indexed[] {
  if (table === null) {
    table = ciqual.map((row) => ({ ...row, tokens: normalise(row.name), tokensEn: normalise(row.nameEn) }));
  }
  return table;
}

export function byCode(code: number): CiqualFood | null {
  const row = load().find((candidate) => candidate.code === code);
  if (row === undefined) return null;
  return strip(row);
}

function strip(row: Indexed): CiqualFood {
  const { tokens, tokensEn, ...food } = row;
  void tokens;
  void tokensEn;
  return food;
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
export function search(query: string, limit = 4, language: Language = 'fr'): CiqualFood[] {
  if (language === 'fr') return closest(normalise(query), (row) => row.tokens, (row) => row.name, limit, false);
  const asked = normalise(query).filter((word) => !ENGLISH_FILLERS.has(word));
  const found = closest(asked, (row) => row.tokensEn, (row) => row.nameEn, limit, true);
  return found.length > 0 ? found : closest(asked, (row) => row.tokens, (row) => row.name, limit, false);
}

function closest(
  asked: string[],
  tokensOf: (row: Indexed) => string[],
  nameOf: (row: Indexed) => string,
  limit: number,
  /** Rank whole words and names that open with an asked word first. */
  exact: boolean,
): CiqualFood[] {
  if (asked.length === 0) return [];

  // In the English names a whole word counts for more than the start of one,
  // and a name that opens with an asked word is that food rather than a dish
  // made with it: "butter" wants "Butter, 80% fat" before "Cocoa butter". With
  // the old order the model asked again in English, one more round-trip. The
  // French order is left as it was measured.
  const scored: { row: Indexed; hits: number; whole: number; leads: boolean }[] = [];
  for (const row of load()) {
    const tokens = tokensOf(row);
    let hits = 0;
    let whole = 0;
    for (const word of asked) {
      if (tokens.includes(word)) {
        hits += 1;
        whole += 1;
      } else if (tokens.some((token) => token.startsWith(word) || word.startsWith(token))) {
        hits += 1;
      }
    }
    if (hits > 0) scored.push({ row, hits, whole, leads: asked.includes(tokens[0] ?? '') });
  }

  return scored
    .sort(
      (a, b) =>
        b.hits - a.hits ||
        (exact ? b.whole - a.whole || Number(b.leads) - Number(a.leads) : 0) ||
        nameOf(a.row).length - nameOf(b.row).length,
    )
    .slice(0, limit)
    .map(({ row }) => strip(row));
}

/**
 * What the tool hands back: enough to choose, little enough to read. French
 * reads the French names, English the English ones.
 */
export function describeCandidates(queries: string[], language: Language = 'fr'): string {
  return queries
    .map((query) => {
      const found = search(query, 4, language);
      if (language === 'fr') {
        if (found.length === 0) return `${query}: rien de proche dans Ciqual`;
        const lines = found.map(
          (food) =>
            `  - code ${food.code}: ${food.name} (${food.kcal} kcal, ` +
            `${food.proteinG} g prot, ${food.carbG} g gluc, ${food.fatG} g lip, ${food.fiberG} g fibres pour 100 g)`,
        );
        return `${query}:\n${lines.join('\n')}`;
      }
      if (found.length === 0) return `${query}: nothing close in Ciqual`;
      const lines = found.map(
        (food) =>
          `  - code ${food.code}: ${food.nameEn} (${food.kcal} kcal, ` +
          `${food.proteinG} g protein, ${food.carbG} g carbs, ${food.fatG} g fat, ${food.fiberG} g fiber per 100 g)`,
      );
      return `${query}:\n${lines.join('\n')}`;
    })
    .join('\n');
}

const NAMES = { names: list(text(1, 60), { min: 1, max: 20 }) };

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

const TOOLS: Record<Language, AgentTool> = {
  fr: defineAgentTool({
    name: 'ciqual',
    description: DESCRIPTIONS.fr,
    input: NAMES,
    handler: ({ names }) => Effect.sync(() => describeCandidates(names, 'fr')),
  }),
  en: defineAgentTool({
    name: 'ciqual',
    description: DESCRIPTIONS.en,
    input: NAMES,
    handler: ({ names }) => Effect.sync(() => describeCandidates(names, 'en')),
  }),
};

/** What the model may look up on the way to its answer, in the person's language. */
export function ciqualTool(language: Language): AgentTool {
  return TOOLS[language];
}

/** The French lookup, which the French evaluations run with. */
export const CIQUAL_TOOL = ciqualTool('fr');

/**
 * Replaces what the model guessed with what the table says, wherever it
 * matched a line to an entry. The model still owns what is on the plate and
 * how much of it; the calories per gram are a thing to look up.
 */
export function ground(estimation: PhotoEstimation): Estimation {
  return { ...estimation, items: estimation.items.map(groundItem) };
}

/** One line of it, so a food streams with its table values already in place. */
export function groundItem(item: PhotoEstimationItem): EstimationItem {
  const code = item.grams > 0 ? item.ciqualCode : null;
  const food = code === null ? null : byCode(code);

  if (food !== null && food.kcal > 0) {
    const share = item.grams / 100;
    return {
      ...item,
      kcal: Math.round(food.kcal * share),
      proteinG: round1(food.proteinG * share),
      carbG: round1(food.carbG * share),
      fatG: round1(food.fatG * share),
      fiberG: round1(food.fiberG * share),
      alcoholG: round1(food.alcoholG * share),
    };
  }

  const complete = [item.kcal, item.proteinG, item.carbG, item.fatG, item.fiberG, item.alcoholG].every(
    (value) => value !== null,
  );
  return {
    ...item,
    // No entry, or an entry with no energy: the model's guess stands.
    ciqualCode: code === null ? item.ciqualCode : null,
    kcal: item.kcal ?? 0,
    proteinG: item.proteinG ?? 0,
    carbG: item.carbG ?? 0,
    fatG: item.fatG ?? 0,
    fiberG: item.fiberG ?? 0,
    alcoholG: item.alcoholG ?? 0,
    // Figures left to a table that has none: shown as a doubt to settle, never counted as nothing.
    confidence: complete ? item.confidence : Math.min(item.confidence, COUNTED_CONFIDENCE / 2),
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
