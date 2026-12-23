import * as Schema from 'effect/Schema';

import { text, withDefault } from './limits.ts';

/** An `Ingredient` as the model writes it: it may leave out what goes without saying. */
export const IngredientAnswer = Schema.Struct({
  name: text(1),
  quantity: Schema.String.pipe(Schema.NullOr, withDefault(null)),
  alternative: Schema.String.pipe(Schema.NullOr, withDefault(null)),
});
