import * as Schema from 'effect/Schema';

/** The languages Gloups speaks. */
export const Language = Schema.Literals(['en', 'fr']);
export type Language = typeof Language.Type;
