import { safeParse, list, orElse } from '@gloups/contracts';
import { Data, Effect, Schema } from 'effect';
import { type HttpClient, HttpClientResponse } from 'effect/http';
import { observeDependency } from '../../observability/operations';
import type { Alternative, CatalogProduct } from '../domain/product';

/** Crowd-sourced fields: one of the wrong type reads as missing, and the rest of the product stands. */
function lenient<S extends Schema.Top>(schema: S) {
  return Schema.optionalKey(orElse(Schema.UndefinedOr(schema), undefined));
}

const offNumber = lenient(Schema.Finite);
const offString = lenient(Schema.String);
const offTags = Schema.String.pipe(list, lenient);
const offQuantity = lenient(Schema.Union([Schema.Finite, Schema.String]));

const offNutrimentsSchema = Schema.Struct({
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
});

/** The slice Gloups reads. The crowd-sourced payload is often incomplete. */
const offProductSchema = Schema.Struct({
  product_name: offString,
  product_name_fr: offString,
  product_name_en: offString,
  brands: offString,
  nutriments: lenient(offNutrimentsSchema),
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

type OffProduct = typeof offProductSchema.Type;

const productResponseSchema = Schema.Struct({
  // Required: an answer without it is a page in front of the API, not a verdict.
  status: Schema.Finite,
  product: Schema.optionalKey(offProductSchema),
});

const searchResponseSchema = Schema.Struct({
  products: Schema.optionalKey(list(Schema.Unknown)),
});

const shelfProductSchema = Schema.Struct({
  ...offProductSchema.fields, code: Schema.optionalKey(Schema.String) });

export class OpenFoodFactsError extends Data.TaggedError('OpenFoodFactsError')<{
  readonly cause: unknown;
}> {}

/** It answered, but not with the data: a throttle or an outage on its side. */
export class OpenFoodFactsRefused extends Data.TaggedError('OpenFoodFactsRefused') {}

/**
 * How long each kind of call may take. A product or a taxonomy read comes back
 * in a fraction of a second, so 3 s is already an outage; a shelf search takes
 * 1.4 to 3 s on a good day, so it gets 8. The name is also the metric label.
 */
const CALLS = {
  product: { deadline: '3 seconds', missing: 'null' },
  additives: { deadline: '3 seconds', missing: 'failure' },
  shelf: { deadline: '8 seconds', missing: 'failure' },
} as const;

export type OpenFoodFactsCall = keyof typeof CALLS;

/**
 * The answer, or null when Open Food Facts has no such product. Anything else
 * fails: a refusal, a timeout or a page that is not the API, so the caller can
 * tell an outage from an unknown barcode.
 */
export function openFoodFactsJson<A>(
  client: HttpClient.HttpClient,
  url: string,
  schema: Schema.Decoder<A>,
  operation: OpenFoodFactsCall,
) {
  const { deadline, missing } = CALLS[operation];
  const decode = Schema.decodeUnknownEffect(schema);
  return client.get(url).pipe(
    Effect.flatMap(
      HttpClientResponse.matchStatus({
        '2xx': (response) => Effect.flatMap(response.json, decode),
        // Only a product read can be told "no such thing". The taxonomy answers
        // 200 {} for a tag it does not know, so a 404 there is the endpoint gone.
        404: () => (missing === 'null' ? Effect.succeed(null) : Effect.fail(new OpenFoodFactsRefused())),
        orElse: () => Effect.fail(new OpenFoodFactsRefused()),
      }),
    ),
    Effect.timeout(deadline),
    Effect.mapError((cause) =>
      cause instanceof OpenFoodFactsRefused ? cause : new OpenFoodFactsError({ cause }),
    ),
    observeDependency({ dependency: 'catalog', operation, provider: 'open-food-facts' }),
  );
}

const BASE_URL = 'https://world.openfoodfacts.org/api/v2/product';
const SEARCH_URL = 'https://world.openfoodfacts.org/api/v2/search';

/** The FSA scale judges drinks on half the thresholds, so they must be told apart. */
const BEVERAGE_TAGS = new Set([
  'en:beverages',
  'en:drinks',
  'en:waters',
  'en:sodas',
  'en:fruit-juices',
  'en:juices-and-nectars',
  'en:plant-based-beverages',
  'en:hot-beverages',
  'en:alcoholic-beverages',
]);
const FIELDS = [
  'product_name',
  'product_name_fr',
  'product_name_en',
  'brands',
  'nutriments',
  'nutriscore_grade',
  'nutriscore_score',
  'nova_group',
  'additives_tags',
  'labels_tags',
  'allergens_tags',
  'ingredients_text_fr',
  'ingredients_text',
  'categories_tags',
  'serving_quantity',
  'product_quantity',
  'image_front_small_url',
  'image_front_url',
  'image_url',
].join(',');

export const fetchProduct = Effect.fn('fetchProduct')(function* (
  barcode: string,
  client: HttpClient.HttpClient,
) {
  const body = yield* openFoodFactsJson(
    client,
    `${BASE_URL}/${barcode}.json?fields=${FIELDS}`,
    productResponseSchema,
    'product',
  );
  if (body?.status !== 1) return null;
  if (!body.product) return yield* new OpenFoodFactsError({ cause: 'found, with no product' });

  return toCatalogProduct(barcode, body.product);
});

export function toCatalogProduct(barcode: string, product: OffProduct): CatalogProduct | null {
  const name = product.product_name_fr?.trim() || product.product_name?.trim();
  const kcal = product.nutriments?.['energy-kcal_100g'];

  // A product without a name or without calories is useless to us: better to
  // fall back on the AI path than to log a nameless zero.
  if (!name || typeof kcal !== 'number') return null;

  return {
    barcode,
    name,
    nameEn: englishName(product),
    brand: firstBrand(product.brands),
    kcalPer100: kcal,
    proteinPer100: product.nutriments?.proteins_100g ?? 0,
    carbPer100: product.nutriments?.carbohydrates_100g ?? 0,
    fatPer100: product.nutriments?.fat_100g ?? 0,
    fiberPer100: product.nutriments?.fiber_100g ?? 0,
    // Percent by volume into grams: ethanol weighs 0.789 g a millilitre.
    alcoholPer100: Math.round((product.nutriments?.alcohol_100g ?? 0) * 0.789 * 10) / 10,
    sugarsPer100: product.nutriments?.sugars_100g ?? null,
    satFatPer100: product.nutriments?.['saturated-fat_100g'] ?? null,
    saltPer100: product.nutriments?.salt_100g ?? null,
    nutriscoreGrade: grade_(product.nutriscore_grade),
    nutriscorePoints: typeof product.nutriscore_score === 'number' ? product.nutriscore_score : null,
    novaGroup: typeof product.nova_group === 'number' ? product.nova_group : null,
    additives: (product.additives_tags ?? []).map((tag) => tag.replace('en:', '')),
    organic: (product.labels_tags ?? []).some((tag) => tag.includes('organic')),
    allergens: (product.allergens_tags ?? []).map((tag) => tag.replace(/^[a-z]{2}:/, '')),
    ingredients: product.ingredients_text_fr?.trim() || product.ingredients_text?.trim() || null,
    categories: shelvesOf(product.categories_tags),
    beverage: (product.categories_tags ?? []).some((tag) => BEVERAGE_TAGS.has(tag)),
    servingG: toGrams(product.serving_quantity),
    packageG: toGrams(product.product_quantity),
    // The small front image is enough for a thumbnail and a tenth of the weight.
    imageUrl: product.image_front_small_url ?? product.image_front_url ?? product.image_url ?? null,
  };
}

/** The name for English: the English one, else the label's own. Null leaves the French one. */
function englishName(product: OffProduct): string | null {
  return product.product_name_en?.trim() || product.product_name?.trim() || null;
}

/**
 * The shelves this product sits on, narrowest first. Only canonical slugs
 * count: a tag still carrying its French words is untranslated, and the
 * search cannot match it.
 */
export function shelvesOf(tags?: string[]): string[] {
  return (tags ?? []).filter((tag) => /^en:[a-z0-9-]+$/.test(tag)).reverse();
}

/** Anything but the five letters means the rating could not be computed. */
function grade_(value?: string): string | null {
  return value !== undefined && /^[a-e]$/.test(value) ? value : null;
}

function firstBrand(brands?: string): string | null {
  const first = brands?.split(',')[0]?.trim();
  return first && first.length > 0 ? first : null;
}

function toGrams(value: number | string | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string') return null;

  const parsed = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Better-rated products off the same shelf. Open Food Facts accepts a grade
 * filter and then ignores it, so the whole shelf is fetched once and sorted
 * here: one request, and a rule we can test.
 */
export const fetchAlternatives = Effect.fn('fetchAlternatives')(function* (
  shelves: string[],
  betterThan: string,
  client: HttpClient.HttpClient,
  limit: number = 3,
) {
  // Outwards from the narrowest shelf: "confectionary-based-spreads" holds
  // nothing but Nutella, and one step out is where the answers are.
  for (const shelf of shelves.slice(0, 3)) {
    // A refused shelf is the shared rate limit far more often than an outage:
    // the next shelf usually answers. A shelf that does not answer at all ends it.
    const found = yield* searchShelf(shelf, betterThan, client, limit).pipe(
      Effect.catchTag('OpenFoodFactsRefused', () => Effect.succeed([])),
    );
    if (found.length > 0) return found;
  }
  return [];
});

const searchShelf = Effect.fn('searchShelf')(function* (
  shelf: string,
  betterThan: string,
  client: HttpClient.HttpClient,
  limit: number,
) {
  const query = new URLSearchParams({
    categories_tags: shelf,
    fields:
      'code,product_name,product_name_fr,product_name_en,brands,nutriscore_grade,nova_group,nutriments,image_front_small_url',
    sort_by: 'popularity_key',
    page_size: '100',
  });

  const body = yield* openFoodFactsJson(client, `${SEARCH_URL}?${query.toString()}`, searchResponseSchema, 'shelf');
  const products = (body?.products ?? []).flatMap((entry) => {
    const parsed = safeParse(shelfProductSchema, entry);
    return parsed.success ? [parsed.data] : [];
  });
  return pickAlternatives(products, betterThan, limit);
});

/**
 * The shelf keeps its popularity order within a grade: a better rating first,
 * then what people actually buy. One line per product, whatever the number of
 * barcodes the same jar is sold under.
 */
export function pickAlternatives(
  products: (OffProduct & { code?: string })[],
  betterThan: string,
  limit: number = 3,
): Alternative[] {
  const seen = new Set<string>();
  const found: Alternative[] = [];

  for (const product of products) {
    const alternative = toAlternative(product);
    if (alternative === null || alternative.nutriscoreGrade >= betterThan) continue;

    // One line per brand: three sugar-free colas are one suggestion, not three.
    const key = (alternative.brand ?? alternative.name).toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (seen.has(key)) continue;

    seen.add(key);
    found.push(alternative);
  }

  return found.sort((a, b) => a.nutriscoreGrade.localeCompare(b.nutriscoreGrade)).slice(0, limit);
}

export function toAlternative(product: OffProduct & { code?: string }): Alternative | null {
  const name = product.product_name_fr?.trim() || product.product_name?.trim();
  const grade = grade_(product.nutriscore_grade);
  if (!product.code || !name || grade === null) return null;

  return {
    barcode: product.code,
    name,
    nameEn: englishName(product),
    brand: firstBrand(product.brands),
    nutriscoreGrade: grade,
    novaGroup: typeof product.nova_group === 'number' ? product.nova_group : null,
    kcalPer100: product.nutriments?.['energy-kcal_100g'] ?? 0,
    imageUrl: product.image_front_small_url ?? null,
  };
}
