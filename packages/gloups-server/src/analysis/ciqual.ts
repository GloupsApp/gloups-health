import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { COUNTED_CONFIDENCE, type Estimation, type EstimationItem } from '@mioum/contracts';
import type { PhotoEstimation, PhotoEstimationItem } from './schema';
import type { AgentTool } from '../ai/agent.service';

/**
 * The ANSES Ciqual table, per hundred grams. The model says what is on the
 * plate and how much of it; this says what that weighs in calories, which is
 * a thing to look up rather than to remember.
 */
export interface CiqualFood {
  code: number;
  name: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

interface Indexed extends CiqualFood {
  tokens: string[];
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
    const rows = JSON.parse(
      readFileSync(resolve(__dirname, '../../data/ciqual.json'), 'utf8'),
    ) as CiqualFood[];
    table = rows.map((row) => ({ ...row, tokens: normalise(row.name) }));
  }
  return table;
}

export function byCode(code: number): CiqualFood | null {
  const row = load().find((candidate) => candidate.code === code);
  if (row === undefined) return null;
  const { tokens, ...food } = row;
  void tokens;
  return food;
}

/**
 * The closest names to what was asked, most of the asked words first, the
 * shortest name among equals: "Riz blanc, cuit" before "Riz blanc, cuit, à
 * la cantonaise" when both match every word.
 */
export function search(query: string, limit = 4): CiqualFood[] {
  const asked = normalise(query);
  if (asked.length === 0) return [];

  const scored: { row: Indexed; hits: number }[] = [];
  for (const row of load()) {
    let hits = 0;
    for (const word of asked) {
      if (row.tokens.some((token) => token.startsWith(word) || word.startsWith(token))) hits += 1;
    }
    if (hits > 0) scored.push({ row, hits });
  }

  return scored
    .sort((a, b) => b.hits - a.hits || a.row.name.length - b.row.name.length)
    .slice(0, limit)
    .map(({ row }) => {
      const { tokens, ...food } = row;
      void tokens;
      return food;
    });
}

/** What the tool hands back: enough to choose, little enough to read. */
export function describeCandidates(queries: string[]): string {
  return queries
    .map((query) => {
      const found = search(query);
      if (found.length === 0) return `${query}: rien de proche dans Ciqual`;
      const lines = found.map(
        (food) =>
          `  - code ${food.code}: ${food.name} (${food.kcal} kcal, ` +
          `${food.proteinG} g prot, ${food.carbG} g gluc, ${food.fatG} g lip, ${food.fiberG} g fibres pour 100 g)`,
      );
      return `${query}:\n${lines.join('\n')}`;
    })
    .join('\n');
}

/** What the model may look up on the way to its answer. */
export const CIQUAL_TOOL: AgentTool = {
  name: 'ciqual',
  description:
    "Cherche des aliments dans la table de composition Ciqual de l'ANSES. Donne en un seul appel " +
    "le nom simple de chaque aliment de l'assiette, en français, avec sa cuisson: \"riz blanc cuit\", " +
    "\"patate douce cuite\", \"huile d'olive\", \"feta\". Renvoie pour chacun quelques entrées avec leur " +
    'code et leurs valeurs pour 100 g.',
  input: { names: z.array(z.string().min(1).max(60)).min(1).max(20) },
  handler: async ({ names }: { names: string[] }) => describeCandidates(names),
};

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
