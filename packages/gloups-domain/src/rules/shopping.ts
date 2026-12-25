import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Str from 'effect/String';

import { inPantry } from './aisle.ts';

/**
 * What a planned meal needs, minus what is already waiting on the list:
 * planning the same dinner twice must not buy the cabillaud twice.
 */
export const linesToBuy: {
  (
    waiting: readonly string[],
    pantry: readonly string[],
  ): <L extends { readonly name: string }>(lines: readonly L[]) => L[];
  <L extends { readonly name: string }>(
    lines: readonly L[],
    waiting: readonly string[],
    pantry: readonly string[],
  ): L[];
} = dual(
  3,
  <L extends { readonly name: string }>(
    lines: readonly L[],
    waiting: readonly string[],
    pantry: readonly string[],
  ): L[] => {
    const known = new Set(Arr.map(waiting, Str.toLowerCase));
    return Arr.filter(lines, ({ name }) => !known.has(Str.toLowerCase(name)) && !inPantry(name, pantry));
  },
);
