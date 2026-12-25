import { AdditiveFacts, type BetterProduct, type Product } from '@gloups/domain/rules/product';
import { Array as Arr, Effect, HashSet, Number as Num, Order, pipe, Record as Rec, Schema, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { observeDependency } from '../Telemetry/Metrics.ts';

/*
 * The outside source of products: names, figures, additives and pictures, all
 * written by volunteers, so any field may be missing or wrong.
 */

/** Who asks, as their terms of use want it. It names the app and nobody using it. */
const USER_AGENT = 'Gloups/0.1 (hello@gloups.app)';

/** A client that says who asks, and gives nothing of our traces away. */
export const askingOpenFoodFacts = (http: HttpClient.HttpClient): HttpClient.HttpClient =>
  http.pipe(
    HttpClient.mapRequest(HttpClientRequest.setHeader('user-agent', USER_AGENT)),
    HttpClient.transformResponse(Effect.provideService(HttpClient.TracerPropagationEnabled, false)),
  );

/** One of the wrong type reads as missing, and the rest of the product stands. */
function lenient<S extends Schema.Top>(schema: S) {
  return Schema.UndefinedOr(schema).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(undefined)),
    Schema.optionalKey,
  );
}

const offNumber = lenient(Schema.Finite);
const offString = lenient(Schema.String);
const offTags = Schema.String.pipe(Schema.Array, lenient);
const offQuantity = lenient(Schema.Union([Schema.Finite, Schema.String]));

/** The slice we read. */
const OffProduct = Schema.Struct({
  product_name: offString,
  product_name_fr: offString,
  product_name_en: offString,
  brands: offString,
  nutriments: lenient(
    Schema.Struct({
      'energy-kcal_100g': offNumber,
      proteins_100g: offNumber,
      carbohydrates_100g: offNumber,
      fat_100g: offNumber,
      fiber_100g: offNumber,
      /** Percent by volume, as the label prints it. */
      alcohol_100g: offNumber,
      sugars_100g: offNumber,
      'saturated-fat_100g': offNumber,
      salt_100g: offNumber,
    }),
  ),
  nutriscore_grade: offString,
  nutriscore_score: offNumber,
  nova_group: offNumber,
  additives_tags: offTags,
  labels_tags: offTags,
  allergens_tags: offTags,
  ingredients_text_fr: offString,
  ingredients_text: offString,
  categories_tags: offTags,
  serving_quantity: offQuantity,
  product_quantity: offQuantity,
  image_front_small_url: offString,
  image_front_url: offString,
  image_url: offString,
});
type OffProduct = typeof OffProduct.Type;

const ShelfProduct = Schema.Struct({ ...OffProduct.fields, code: Schema.optionalKey(Schema.String) });
type ShelfProduct = typeof ShelfProduct.Type;
const readShelfProduct = Schema.decodeUnknownOption(ShelfProduct);

const ProductAnswer = Schema.Struct({
  // Required: an answer without it is a page in front of the API, not a verdict.
  status: Schema.Finite,
  product: Schema.optionalKey(OffProduct),
});

const ShelfAnswer = Schema.Struct({ products: Schema.Unknown.pipe(Schema.Array, Schema.optionalKey) });

export class OpenFoodFactsError extends Schema.TaggedError<
  OpenFoodFactsError,
  { readonly brand: unique symbol }
>()('OpenFoodFactsError', { cause: Schema.Unknown }) {}

/** It answered, but not with the data: a throttle or an outage on its side. */
export class OpenFoodFactsRefused extends Schema.TaggedError<
  OpenFoodFactsRefused,
  { readonly brand: unique symbol }
>()('OpenFoodFactsRefused', {}) {}

const isRefused = Schema.is(OpenFoodFactsRefused);

/**
 * How long each kind of call may take. A product or a taxonomy read comes back
 * in a fraction of a second, so 3 s is already an outage; a shelf search takes
 * 1.4 to 3 s on a good day, so it gets 8. The name is also the metric label.
 */
const CALLS = {
  product: { deadline: '3 seconds', canBeMissing: true },
  // The taxonomy answers 200 {} for a tag it does not know, so a 404 there is the endpoint gone.
  additives: { deadline: '3 seconds', canBeMissing: false },
  shelf: { deadline: '8 seconds', canBeMissing: false },
} as const;

/**
 * The answer, or null when there is no such product. Anything else fails: a
 * refusal, a timeout or a page that is not the API, so that an outage is never
 * read as an unknown barcode.
 */
const ask = <A>(
  http: HttpClient.HttpClient,
  operation: keyof typeof CALLS,
  request: { readonly url: string; readonly query: Record<string, string>; readonly answer: Schema.Decoder<A> },
): Effect.Effect<A | null, OpenFoodFactsError | OpenFoodFactsRefused> => {
  const { deadline, canBeMissing } = CALLS[operation];
  const decode = Schema.decodeUnknownEffect(request.answer);
  return http.get(request.url, { urlParams: request.query }).pipe(
    Effect.flatMap(
      HttpClientResponse.matchStatus({
        '2xx': (response) => Effect.flatMap(response.json, decode),
        404: () => (canBeMissing ? Effect.succeed(null) : Effect.fail(OpenFoodFactsRefused.make())),
        orElse: () => Effect.fail(OpenFoodFactsRefused.make()),
      }),
    ),
    Effect.timeout(deadline),
    Effect.mapError((cause) => (isRefused(cause) ? cause : OpenFoodFactsError.make({ cause }))),
    observeDependency({ dependency: 'catalog', operation, provider: 'open-food-facts' }),
  );
};

const API = 'https://world.openfoodfacts.org/api/v2';

/** The text without its surrounding spaces, or null when nothing is left. */
function filled(value: string | undefined): string | null {
  const text = Str.trim(value ?? '');
  return text === '' ? null : text;
}

const frenchName = (product: OffProduct) => filled(product.product_name_fr) ?? filled(product.product_name);
/** The English one, else the label's own. Null leaves the French one. */
const englishName = (product: OffProduct) => filled(product.product_name_en) ?? filled(product.product_name);
const firstBrand = (product: OffProduct) => filled(Str.split(product.brands ?? '', ',')[0]);

/** Anything but the five letters means the rating could not be computed. */
const gradeOf = ({ nutriscore_grade: grade }: OffProduct) =>
  grade !== undefined && /^[a-e]$/.test(grade) ? grade : null;

function toGrams(value: number | string | undefined): number | null {
  const grams = typeof value === 'string' ? Number.parseFloat(Str.replace(value, ',', '.')) : value;
  return grams !== undefined && Number.isFinite(grams) && grams > 0 ? grams : null;
}

/** Drinks are judged on half the thresholds, so they must be told apart. */
const BEVERAGES = HashSet.make(
  'en:beverages',
  'en:drinks',
  'en:waters',
  'en:sodas',
  'en:fruit-juices',
  'en:juices-and-nectars',
  'en:plant-based-beverages',
  'en:hot-beverages',
  'en:alcoholic-beverages',
);

/**
 * The shelves this product sits on, narrowest first. Only canonical slugs
 * count: a tag still carrying its French words is untranslated, and the
 * search cannot match it.
 */
export const shelvesOf = (tags: readonly string[]): string[] =>
  Arr.reverse(Arr.filter(tags, (tag) => /^en:[a-z0-9-]+$/.test(tag)));

/** Null without a name or calories: useless to us, and better read by the model than logged as a nameless zero. */
export const toProduct: {
  (product: OffProduct): (barcode: string) => Product | null;
  (barcode: string, product: OffProduct): Product | null;
} = dual(2, (barcode: string, product: OffProduct): Product | null => {
  const name = frenchName(product);
  const label = product.nutriments ?? {};
  const kcal = label['energy-kcal_100g'];
  if (name === null || kcal === undefined) return null;
  const categories = product.categories_tags ?? [];

  return {
    barcode,
    name,
    nameEn: englishName(product),
    brand: firstBrand(product),
    kcalPer100: kcal,
    proteinPer100: label.proteins_100g ?? 0,
    carbPer100: label.carbohydrates_100g ?? 0,
    fatPer100: label.fat_100g ?? 0,
    fiberPer100: label.fiber_100g ?? 0,
    // Percent by volume into grams: ethanol weighs 0.789 g a millilitre.
    alcoholPer100: Num.round((label.alcohol_100g ?? 0) * 0.789, 1),
    sugarsPer100: label.sugars_100g ?? null,
    satFatPer100: label['saturated-fat_100g'] ?? null,
    saltPer100: label.salt_100g ?? null,
    nutriscoreGrade: gradeOf(product),
    nutriscorePoints: product.nutriscore_score ?? null,
    novaGroup: product.nova_group ?? null,
    additives: Arr.map(product.additives_tags ?? [], Str.replace('en:', '')),
    organic: Arr.some(product.labels_tags ?? [], Str.includes('organic')),
    allergens: Arr.map(product.allergens_tags ?? [], Str.replace(/^[a-z]{2}:/, '')),
    ingredients: filled(product.ingredients_text_fr) ?? filled(product.ingredients_text),
    categories: shelvesOf(categories),
    beverage: Arr.some(categories, (tag) => HashSet.has(BEVERAGES, tag)),
    servingG: toGrams(product.serving_quantity),
    packageG: toGrams(product.product_quantity),
    // The small front image is enough for a thumbnail and a tenth of the weight.
    imageUrl: product.image_front_small_url ?? product.image_front_url ?? product.image_url ?? null,
  };
});

/** Null when there is no such product, or it says too little to be one. */
export const fetchProduct = Effect.fn('OpenFoodFacts.fetchProduct')(function* (
  http: HttpClient.HttpClient,
  barcode: string,
) {
  const body = yield* ask(http, 'product', {
    url: `${API}/product/${encodeURIComponent(barcode)}.json`,
    query: { fields: Arr.join(Rec.keys(OffProduct.fields), ',') },
    answer: ProductAnswer,
  });
  if (body?.status !== 1) return null;
  if (body.product === undefined) return yield* OpenFoodFactsError.make({ cause: 'found, with no product' });
  return toProduct(barcode, body.product);
});

export function toBetterProduct(product: ShelfProduct): BetterProduct | null {
  const name = frenchName(product);
  const grade = gradeOf(product);
  const barcode = filled(product.code);
  if (barcode === null || name === null || grade === null) return null;
  return {
    barcode,
    name,
    nameEn: englishName(product),
    brand: firstBrand(product),
    nutriscoreGrade: grade,
    novaGroup: product.nova_group ?? null,
    kcalPer100: product.nutriments?.['energy-kcal_100g'] ?? 0,
    imageUrl: product.image_front_small_url ?? null,
  };
}

/** As many as a product's page shows. */
const SUGGESTIONS = 3;

/**
 * A better rating first, then what people actually buy, which is the order the
 * shelf comes in. One line per brand: three sugar-free colas are one suggestion.
 */
export const pickBetter: {
  (grade: string): (shelf: readonly ShelfProduct[]) => BetterProduct[];
  (shelf: readonly ShelfProduct[], grade: string): BetterProduct[];
} = dual(2, (shelf: readonly ShelfProduct[], grade: string): BetterProduct[] =>
  pipe(
    Arr.map(shelf, toBetterProduct),
    Arr.filter((product): product is BetterProduct => product !== null && product.nutriscoreGrade < grade),
    Arr.dedupeWith((one, other) => maker(one) === maker(other)),
    Arr.sortWith((product) => product.nutriscoreGrade, Order.String),
    Arr.take(SUGGESTIONS),
  ),
);

const maker = (product: BetterProduct) =>
  pipe(product.brand ?? product.name, Str.toLowerCase, Str.replace(/[^\p{L}\p{N}]+/gu, ''));

/** They accept a filter on the grade, then ignore it: the whole shelf comes, and is sorted here. */
const searchShelf = Effect.fn('OpenFoodFacts.searchShelf')(function* (
  http: HttpClient.HttpClient,
  shelf: string,
  grade: string,
) {
  const body = yield* ask(http, 'shelf', {
    url: `${API}/search`,
    query: {
      categories_tags: shelf,
      fields:
        'code,product_name,product_name_fr,product_name_en,brands,nutriscore_grade,nova_group,nutriments,image_front_small_url',
      sort_by: 'popularity_key',
      page_size: '100',
    },
    answer: ShelfAnswer,
  });
  const products = Arr.getSomes(Arr.map(body?.products ?? [], (one) => readShelfProduct(one)));
  return pickBetter(products, grade);
});

/**
 * Outwards from the narrowest shelf, which often holds one brand and nothing
 * else: one step out is where the answers are.
 */
export const fetchBetter = Effect.fn('OpenFoodFacts.fetchBetter')(function* (
  http: HttpClient.HttpClient,
  shelves: readonly string[],
  grade: string,
) {
  for (const shelf of Arr.take(shelves, 3)) {
    // A refused shelf is the shared rate limit far more often than an outage:
    // the next shelf usually answers. A shelf that does not answer at all ends it.
    const found = yield* searchShelf(http, shelf, grade).pipe(
      Effect.catchTag('OpenFoodFactsRefused', () => Effect.succeed([])),
    );
    if (found.length > 0) return found;
  }
  return [];
});

const inEnglish = Schema.optionalKey(Schema.Record(Schema.String, Schema.String));

/** What the European Food Safety Authority says of each additive. */
export const AdditiveTaxonomy = Schema.Record(
  Schema.String,
  Schema.Struct({
    name: inEnglish,
    efsa_evaluation_overexposure_risk: inEnglish,
    efsa_evaluation_adi: inEnglish,
    efsa_evaluation_url: inEnglish,
  }),
);
export type AdditiveTaxonomy = typeof AdditiveTaxonomy.Type;

/** A missing verdict is "unknown", never "safe": most additives have not been looked at again. */
const RISKS: Record<string, AdditiveFacts['risk']> = { 'en:high': 'high', 'en:moderate': 'moderate', 'en:no': 'none' };

export const toAdditiveFacts = (taxonomy: AdditiveTaxonomy): AdditiveFacts[] =>
  Arr.map(Rec.toEntries(taxonomy), ([tag, entry]) => {
    const code = Str.replace(tag, 'en:', '');
    return AdditiveFacts.make({
      code,
      name: Str.replace(entry.name?.en ?? Str.toUpperCase(code), /^E\d+[a-z]* - /i, ''),
      risk: RISKS[entry.efsa_evaluation_overexposure_risk?.en ?? ''] ?? 'unknown',
      adi: entry.efsa_evaluation_adi?.en ?? null,
      sourceUrl: entry.efsa_evaluation_url?.en ?? null,
    });
  });

export const fetchAdditives = Effect.fn('OpenFoodFacts.fetchAdditives')(function* (
  http: HttpClient.HttpClient,
  codes: readonly string[],
) {
  const body = yield* ask(http, 'additives', {
    url: `${API}/taxonomy`,
    query: { tagtype: 'additives', tags: Arr.join(Arr.map(codes, (code) => `en:${code}`), ',') },
    answer: AdditiveTaxonomy,
  });
  return toAdditiveFacts(body ?? {});
});

/**
 * The export writes images.openfoodfacts.org, which serves a seven kilobyte
 * thumbnail in fourteen seconds. The same path on their CDN answers in a
 * sixth of a second.
 */
const SLOW_IMAGES = 'https://images.openfoodfacts.org/';
const IMAGES = 'https://static.openfoodfacts.org/';

/** A picture's bytes, or null when it cannot be had. */
export const fetchImage = Effect.fn('OpenFoodFacts.fetchImage')(function* (
  http: HttpClient.HttpClient,
  thumbnail: string,
  full: boolean,
) {
  // Every cut of a picture is named alike and ends with its size.
  const cut = full ? Str.replace(thumbnail, /\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;
  const url = Str.replace(cut, SLOW_IMAGES, IMAGES);
  // The address is imported data: the Worker fetches nothing but their own images.
  if (!Str.startsWith(url, IMAGES)) return null;
  return yield* http.get(url).pipe(
    Effect.flatMap(
      HttpClientResponse.matchStatus({
        '2xx': (response) => response.arrayBuffer,
        // The addresses come from an export, so some pictures are gone: that is an answer, not an outage.
        404: () => Effect.succeed(null),
        orElse: () => Effect.fail(OpenFoodFactsRefused.make()),
      }),
    ),
    Effect.timeout('20 seconds'),
    observeDependency({ dependency: 'catalog', operation: 'image', provider: 'open-food-facts' }),
    Effect.map((body) => (body === null || body.byteLength === 0 ? null : new Uint8Array(body))),
    Effect.orElseSucceed(() => null),
  );
});
