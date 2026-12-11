import { inPantry } from '@gloups/contracts';
import { Array as Arr, Schema, String as Str } from 'effect';
import { dual } from 'effect/Function';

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
export const linesToBuy: {
  (waiting: readonly string[], pantry: Pantry): (lines: readonly ShoppingLine[]) => ShoppingLine[];
  (lines: readonly ShoppingLine[], waiting: readonly string[], pantry: Pantry): ShoppingLine[];
} = dual(3, (lines: readonly ShoppingLine[], waiting: readonly string[], pantry: Pantry): ShoppingLine[] => {
  const known = new Set(Arr.map(waiting, Str.toLowerCase));
  return Arr.filter(lines, ({ name }) => !known.has(Str.toLowerCase(name)) && !inPantry(name, pantry));
});

type Pantry = Parameters<typeof inPantry>[1];
