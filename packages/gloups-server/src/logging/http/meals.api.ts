import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { favoriteLineSchema, mealTypeSchema } from '@gloups/contracts';
import { z } from 'zod';
import { Authenticated } from '../../http/middleware';
import { CoercedDate, QueryText, RequestId, list, positiveUpTo, text } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';

const MealType = fromZod(mealTypeSchema);
const Line = fromZod(favoriteLineSchema);

const Resize = Schema.Struct({
  quantity: positiveUpTo(10000),
  /** Given to say the same portion in other words, not to change it. */
  unit: Schema.optionalKey(text(1, 24)),
});

const Create = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  title: Schema.optionalKey(text(1, 80)),
  eatenAt: Schema.optionalKey(CoercedDate),
  mealType: Schema.optionalKey(MealType),
  items: list(Line, 1, 20),
});

const AddItems = Schema.Union([
  Schema.Struct({ text: text(2, 200) }),
  Schema.Struct({ items: list(Line, 1, 10) }),
]);

const Patch = Schema.Struct({
  mealType: Schema.optionalKey(MealType),
  title: Schema.optionalKey(text(1, 80)),
  eatenAt: Schema.optionalKey(CoercedDate),
}).check(
  Schema.makeFilter(
    (patch) => patch.mealType !== undefined || patch.title !== undefined || patch.eatenAt !== undefined,
    { message: 'empty_patch' },
  ),
);

/** A repeat needs nothing from the body, so a body it cannot read counts as none. */
const Repeat = fromZod(
  z
    .object({ requestId: z.string().min(8).max(64).optional(), mealType: mealTypeSchema.optional() })
    .optional()
    .catch(undefined),
);

const meal = { id: Schema.String };
const item = { id: Schema.String, itemId: Schema.String };
const width = { w: Schema.optionalKey(QueryText) };

export const mealsApi = HttpApiGroup.make('meals')
  .add(HttpApiEndpoint.get('frequent', '/meals/frequent'))
  .add(HttpApiEndpoint.post('create', '/meals', { payload: Create }))
  .add(HttpApiEndpoint.post('repeat', '/meals/:id/repeat', { params: meal, payload: Repeat }))
  .add(HttpApiEndpoint.get('photo', '/meals/:id/photo', { params: meal, query: width }))
  .add(
    HttpApiEndpoint.get('onePhoto', '/meals/:id/photos/:photoId', {
      params: { id: Schema.String, photoId: Schema.String },
      query: width,
    }),
  )
  .add(HttpApiEndpoint.get('get', '/meals/:id', { params: meal }))
  .add(HttpApiEndpoint.patch('update', '/meals/:id', { params: meal, payload: Patch }))
  .add(HttpApiEndpoint.delete('remove', '/meals/:id', { params: meal }))
  .add(
    HttpApiEndpoint.post('swap', '/meals/:id/items/:itemId/swap', {
      params: item,
      payload: Schema.Struct({ name: text(1, 80) }),
    }),
  )
  .add(HttpApiEndpoint.post('confirm', '/meals/:id/items/:itemId/confirm', { params: item }))
  .add(HttpApiEndpoint.patch('resize', '/meals/:id/items/:itemId', { params: item, payload: Resize }))
  .add(HttpApiEndpoint.post('addItems', '/meals/:id/items', { params: meal, payload: AddItems }))
  .add(HttpApiEndpoint.delete('removeItem', '/meals/:id/items/:itemId', { params: item }))
  .add(
    HttpApiEndpoint.post('scale', '/meals/:id/scale', {
      params: meal,
      payload: Schema.Struct({ size: Schema.Literals(['smaller', 'asIs', 'larger']) }),
    }),
  )
  .add(
    HttpApiEndpoint.post('cooking', '/meals/:id/cooking', {
      params: meal,
      payload: Schema.Struct({ fat: Schema.Boolean }),
    }),
  )
  .add(
    HttpApiEndpoint.post('eaten', '/meals/:id/eaten', {
      params: meal,
      payload: Schema.Struct({ share: Schema.Literals(['all', 'quarterLeft', 'halfLeft', 'mostLeft']) }),
    }),
  )
  .add(
    HttpApiEndpoint.post('split', '/meals/:id/split', {
      params: meal,
      payload: Schema.Struct({ itemIds: list(Schema.NonEmptyString, 1, 20) }),
    }),
  )
  .add(
    HttpApiEndpoint.post('correct', '/meals/:id/correct', {
      params: meal,
      payload: Schema.Struct({ text: text(2, 300) }),
    }),
  )
  .middleware(Authenticated);
