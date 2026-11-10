import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import {
  mealTypeSchema,
  coercedDate,
  positiveUpTo,
  additiveRiskSchema,
  mealSchema,
  nutrientFindingSchema,
  productScoreSchema,
  list,
} from '@gloups/contracts';
import { Authenticated, Public } from '../../http/middleware';
import { QueryText, RequestId, created, file } from '../../http/schemas';
import { BadRequestBody, NotFoundBody, UnavailableBody } from '../../http/errors';

const Log = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  barcode: Schema.String,
  grams: positiveUpTo(5000),
  eatenAt: Schema.optionalKey(coercedDate),
  mealType: Schema.optionalKey(mealTypeSchema),
});

const params = { code: Schema.String };

const nullableNumber = Schema.NullOr(Schema.Finite);
const nullableText = Schema.NullOr(Schema.String);

const Product = Schema.Struct({
  barcode: Schema.String,
  name: Schema.String,
  brand: nullableText,
  kcalPer100: Schema.Finite,
  proteinPer100: Schema.Finite,
  carbPer100: Schema.Finite,
  fatPer100: Schema.Finite,
  fiberPer100: Schema.Finite,
  alcoholPer100: Schema.Finite,
  sugarsPer100: nullableNumber,
  satFatPer100: nullableNumber,
  saltPer100: nullableNumber,
  nutriscoreGrade: nullableText,
  nutriscorePoints: nullableNumber,
  novaGroup: nullableNumber,
  additives: list(Schema.String),
  organic: Schema.Boolean,
  allergens: list(Schema.String),
  ingredients: nullableText,
  categories: list(Schema.String),
  beverage: Schema.Boolean,
  servingG: nullableNumber,
  packageG: nullableNumber,
  imageUrl: nullableText,
  portions: list(Schema.Struct({ label: Schema.String, grams: Schema.Finite })),
  score: Schema.NullOr(productScoreSchema),
  additiveFacts: list(
    Schema.Struct({
      code: Schema.String,
      name: Schema.String,
      risk: additiveRiskSchema,
      adi: nullableText,
      sourceUrl: nullableText,
    }),
  ),
  nutrients: list(nutrientFindingSchema),
  /** Sent when the product comes from the stored catalogue. */
  version: Schema.optionalKey(Schema.Finite),
  fetchedAt: Schema.optionalKey(Schema.Date),
  macrosFilled: Schema.optionalKey(Schema.Boolean),
});

const Alternative = Schema.Struct({
  barcode: Schema.String,
  name: Schema.String,
  brand: nullableText,
  nutriscoreGrade: Schema.String,
  novaGroup: nullableNumber,
  kcalPer100: Schema.Finite,
  imageUrl: nullableText,
});

const Manifest = Schema.Struct({
  version: Schema.String,
  products: Schema.Finite,
  bytes: Schema.Finite,
  plainBytes: Schema.optionalKey(Schema.Finite),
  country: Schema.String,
  delta: Schema.NullOr(Schema.Struct({ from: Schema.String, bytes: Schema.Finite })),
});

/** `fr` or `us`; France when left out, as every build before the United States asked. */
const offlineQuery = { country: Schema.optionalKey(QueryText) };

export const catalogApi = HttpApiGroup.make('catalog')
  .add(HttpApiEndpoint.get('manifest', '/catalog/offline/manifest', { error: [BadRequestBody, NotFoundBody], success: Manifest, query: offlineQuery }).middleware(Authenticated))
  .add(HttpApiEndpoint.get('offlineFile', '/catalog/offline/catalog.sqlite', { error: [BadRequestBody, NotFoundBody], success: file('application/vnd.sqlite3'), query: offlineQuery }).middleware(Authenticated))
  .add(HttpApiEndpoint.get('delta', '/catalog/offline/delta.json', { error: [BadRequestBody, NotFoundBody], success: file('application/json'), query: offlineQuery }).middleware(Authenticated))
  .add(
    HttpApiEndpoint.get('search', '/catalog/search', { error: BadRequestBody, success: Schema.Struct({ products: list(Product) }),
      query: { q: Schema.optionalKey(QueryText) },
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('image', '/catalog/image/:code', { error: [BadRequestBody, NotFoundBody], success: file('image/jpeg'),
      params,
      query: { size: Schema.optionalKey(QueryText) },
    }).middleware(Public),
  )
  .add(HttpApiEndpoint.get('barcode', '/catalog/barcode/:code', { error: [BadRequestBody, NotFoundBody, UnavailableBody], success: Product, params }).middleware(Authenticated))
  .add(
    HttpApiEndpoint.get('alternatives', '/catalog/barcode/:code/alternatives', { error: [BadRequestBody, NotFoundBody, UnavailableBody], success: list(Alternative),
      params,
    }).middleware(Authenticated),
  )
  .add(HttpApiEndpoint.post('log', '/catalog/log', { error: [BadRequestBody, NotFoundBody, UnavailableBody], success: created(Schema.Struct({ meal: mealSchema })), payload: Log }).middleware(Authenticated));
