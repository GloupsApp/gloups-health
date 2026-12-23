/** Any value JSON can hold: what a store or an answer gives back, before it is checked. */
export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | JsonObject;

export interface JsonObject {
  readonly [key: string]: Json;
}

/** A field as text, or null when it holds something else or nothing. */
export const textOf = (field: Json | undefined): string | null =>
  field === String(field) ? field : null;
