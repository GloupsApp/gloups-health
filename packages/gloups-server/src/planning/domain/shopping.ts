import { inPantry } from '@gloups/contracts';
import { Schema } from 'effect';

export const ShoppingItemId = Schema.String.pipe(Schema.brand('ShoppingItemId'));
export type ShoppingItemId = typeof ShoppingItemId.Type;

export interface ShoppingLine {
  readonly name: string;
  readonly quantity: string | null;
  readonly alternative: string | null;
}

/**
 * What a planned meal needs, minus what is already waiting on the list:
 * planning the same dinner twice must not buy the cabillaud twice.
 */
export function linesToBuy(
  lines: readonly ShoppingLine[],
  waiting: readonly string[],
  pantry: Parameters<typeof inPantry>[1],
): ShoppingLine[] {
  const known = new Set(waiting.map((name) => name.toLowerCase()));
  return lines.filter(({ name }) => !known.has(name.toLowerCase()) && !inPantry(name, pantry));
}
