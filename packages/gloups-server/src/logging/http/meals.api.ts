import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import {
  favoriteLineSchema,
  mealTypeSchema,
  coercedDate,
  list,
  positiveUpTo,
  text,
  mealSchema,
} from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText, RequestId, QuotaState, created, file } from '../../http/schemas';

const MealType = mealTypeSchema;
const Line = favoriteLineSchema;

const Resize = Schema.Struct({
  quantity: positiveUpTo(10000),
  /** Given to say the same portion in other words, not to change it. */
  unit: Schema.optionalKey(text(1, 24)),
});

const Create = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  title: Schema.optionalKey(text(1, 80)),
  eatenAt: Schema.optionalKey(coercedDate),
  mealType: Schema.optionalKey(MealType),
  items: list(Line, { min: 1, max: 20 }),
});

const AddItems = Schema.Union([
  Schema.Struct({ text: text(2, 200) }),
  Schema.Struct({ items: list(Line, { min: 1, max: 10 }) }),
]);

const Patch = Schema.Struct({
  mealType: Schema.optionalKey(MealType),
  title: Schema.optionalKey(text(1, 80)),
  eatenAt: Schema.optionalKey(coercedDate),
}).check(
  Schema.makeFilter(
    (patch) => patch.mealType !== undefined || patch.title !== undefined || patch.eatenAt !== undefined,
    { message: 'empty_patch' },
  ),
);

/** A repeat needs nothing from the body, so a body it cannot read counts as none. */
export const RepeatBody = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  mealType: Schema.optionalKey(mealTypeSchema),
});

const meal = { id: Schema.String };
const item = { id: Schema.String, itemId: Schema.String };
const width = { w: Schema.optionalKey(QueryText) };

const FrequentMeal = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  totalKcal: Schema.Finite,
  times: Schema.Finite,
});

const MealWithQuota = Schema.Struct({ meal: mealSchema, quota: QuotaState });

export const mealsApi = HttpApiGroup.make('meals')
  .add(HttpApiEndpoint.get('frequent', '/meals/frequent', { success: list(FrequentMeal) }))
  .add(HttpApiEndpoint.post('create', '/meals', { success: created(Schema.Struct({ meal: mealSchema })), payload: Create }))
  .add(HttpApiEndpoint.post('repeat', '/meals/:id/repeat', { success: created(mealSchema), params: meal, payload: Schema.Any }))
  .add(HttpApiEndpoint.get('photo', '/meals/:id/photo', { success: file('image/jpeg'), params: meal, query: width }))
  .add(
    HttpApiEndpoint.get('onePhoto', '/meals/:id/photos/:photoId', { success: file('image/jpeg'),
      params: { id: Schema.String, photoId: Schema.String },
      query: width,
    }),
  )
  .add(HttpApiEndpoint.get('get', '/meals/:id', { success: mealSchema, params: meal }))
  .add(HttpApiEndpoint.patch('update', '/meals/:id', { success: mealSchema, params: meal, payload: Patch }))
  .add(HttpApiEndpoint.delete('remove', '/meals/:id', { params: meal }))
  .add(
    HttpApiEndpoint.post('swap', '/meals/:id/items/:itemId/swap', { success: created(mealSchema),
      params: item,
      payload: Schema.Struct({ name: text(1, 80) }),
    }),
  )
  .add(HttpApiEndpoint.post('confirm', '/meals/:id/items/:itemId/confirm', { success: created(mealSchema), params: item }))
  .add(HttpApiEndpoint.patch('resize', '/meals/:id/items/:itemId', { success: mealSchema, params: item, payload: Resize }))
  .add(HttpApiEndpoint.post('addItems', '/meals/:id/items', { success: created(MealWithQuota), params: meal, payload: AddItems }))
  .add(HttpApiEndpoint.delete('removeItem', '/meals/:id/items/:itemId', { success: mealSchema, params: item }))
  .add(
    HttpApiEndpoint.post('scale', '/meals/:id/scale', { success: created(mealSchema),
      params: meal,
      payload: Schema.Struct({ size: Schema.Literals(['smaller', 'asIs', 'larger']) }),
    }),
  )
  .add(
    HttpApiEndpoint.post('cooking', '/meals/:id/cooking', { success: created(mealSchema),
      params: meal,
      payload: Schema.Struct({ fat: Schema.Boolean }),
    }),
  )
  .add(
    HttpApiEndpoint.post('eaten', '/meals/:id/eaten', { success: created(mealSchema),
      params: meal,
      payload: Schema.Struct({ share: Schema.Literals(['all', 'quarterLeft', 'halfLeft', 'mostLeft']) }),
    }),
  )
  .add(
    HttpApiEndpoint.post('split', '/meals/:id/split', { success: created(Schema.Struct({ left: mealSchema, taken: mealSchema })),
      params: meal,
      payload: Schema.Struct({ itemIds: list(Schema.NonEmptyString, { min: 1, max: 20 }) }),
    }),
  )
  .add(
    HttpApiEndpoint.post('correct', '/meals/:id/correct', { success: created(MealWithQuota),
      params: meal,
      payload: Schema.Struct({ text: text(2, 300) }),
    }),
  )
  .middleware(Authenticated);
