import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Fiber, Option, String as Str } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { PrometheusMetrics } from 'effect/observability';
import { TestClock } from 'effect/testing';
import {
  askingOpenFoodFacts,
  fetchAdditives,
  fetchBetter,
  fetchImage,
  fetchProduct,
  pickBetter,
  shelvesOf,
  toAdditiveFacts,
  toBetterProduct,
  toProduct,
} from './OpenFoodFacts.ts';

const SKYR = '3033710065967';

/** A source that gives each request the next answer in line, and the last one from then on. */
function source(...answers: readonly (() => Response)[]) {
  const asked: { readonly url: URL; readonly headers: Record<string, string> }[] = [];
  const http = askingOpenFoodFacts(
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const next = answers[Math.min(asked.length, answers.length - 1)];
        asked.push({ url, headers: { ...request.headers } });
        return HttpClientResponse.fromWeb(request, next?.() ?? new Response(null, { status: 500 }));
      }),
    ),
  );
  return { http, asked };
}

const failing = (status: number) => () => new Response('', { status });

/** How many of these calls have ended this way so far. */
const countedAs = (outcome: 'ok' | 'error', operation: 'image' | 'product' = 'product') =>
  Effect.map(PrometheusMetrics.format(), (metrics) =>
    Arr.findFirst(
      Str.split(metrics, '\n'),
      (line) =>
        Str.startsWith(line, 'gloups_api_dependency_operations_total{') &&
        Str.includes(line, 'provider="open-food-facts"') &&
        Str.includes(line, `operation="${operation}"`) &&
        Str.includes(line, `outcome="${outcome}"`),
    ).pipe(
      Option.match({ onNone: () => 0, onSome: (line) => Number(Arr.lastNonEmpty(Str.split(line, ' '))) }),
    ),
  );

describe('asking for a product', () => {
  it('reads the answer', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http, asked } = source(() =>
          Response.json({ status: 1, product: { product_name: 'Skyr', nutriments: { 'energy-kcal_100g': 64 } } }),
        );
        const found = yield* fetchProduct(http, SKYR);
        expect(found).toMatchObject({ barcode: SKYR, name: 'Skyr', kcalPer100: 64 });
        expect(asked[0]?.url.pathname).toBe(`/api/v2/product/${SKYR}.json`);
        expect(asked[0]?.url.searchParams.get('fields')).toContain('product_name,product_name_fr,product_name_en');
      }),
    ));

  it('says who asks, and nothing of our traces', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http, asked } = source(failing(404));
        yield* fetchProduct(http, SKYR);
        expect(asked[0]?.headers).toMatchObject({ 'user-agent': 'Gloups/0.1 (hello@gloups.app)' });
        expect(asked[0]?.headers).not.toHaveProperty('traceparent');
        expect(asked[0]?.headers).not.toHaveProperty('b3');
      }),
    ));

  it.each([failing(404), () => Response.json({ status: 0 })])('has nothing for a barcode it does not know', (answer) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const before = yield* countedAs('ok');
        const found = yield* fetchProduct(source(answer).http, SKYR);
        const after = yield* countedAs('ok');
        expect(found).toBeNull();
        expect(after).toBe(before + 1);
      }),
    ),
  );

  it.each([429, 500, 503])('fails on a %i rather than reading it as an unknown barcode', (status) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const before = yield* countedAs('error');
        const failed = yield* fetchProduct(source(failing(status)).http, SKYR).pipe(Effect.flip);
        const after = yield* countedAs('error');
        expect(failed._tag).toBe('OpenFoodFactsRefused');
        expect(after).toBe(before + 1);
      }),
    ));

  it.each([
    ['is not JSON', () => new Response('<html>')],
    ['does not fit', () => Response.json({ status: 'one' })],
    ['is an empty object', () => Response.json({})],
    ['has no product where it says there is one', () => Response.json({ status: 1 })],
  ])('fails when the answer %s', (_, answer) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failed = yield* fetchProduct(source(answer).http, SKYR).pipe(Effect.flip);
        expect(failed._tag).toBe('OpenFoodFactsError');
      }),
    ));

  const silent = HttpClient.make(() => Effect.never);
  /** Still waiting after `before`, and given up a second later. */
  const givesUp = <A>(asking: Effect.Effect<A, { readonly _tag: string }>, before: '2 seconds' | '7 seconds') =>
    Effect.gen(function* () {
      const call = yield* asking.pipe(Effect.flip, Effect.forkChild);
      yield* TestClock.adjust(before);
      expect(call.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust('1 second');
      const failed = yield* Fiber.join(call);
      expect(failed._tag).toBe('OpenFoodFactsError');
    }).pipe(Effect.provide(TestClock.layer()), Effect.runPromise);

  it('gives up on a product after three seconds', () => givesUp(fetchProduct(silent, SKYR), '2 seconds'));

  it('gives up on a shelf after eight', () => givesUp(fetchBetter(silent, ['en:a'], 'c'), '7 seconds'));
});

describe('a product they describe', () => {
  const product = {
    product_name: 'Skyr Nature',
    product_name_fr: 'Skyr nature',
    brands: 'Danone, Light & Free',
    nutriments: { 'energy-kcal_100g': 64, proteins_100g: 11, carbohydrates_100g: 4, fat_100g: 0.2, alcohol_100g: 12 },
    serving_quantity: 150,
    product_quantity: '450',
    image_front_small_url: 'https://images.openfoodfacts.org/skyr-small.jpg',
    image_front_url: 'https://images.openfoodfacts.org/skyr-front.jpg',
  };

  it('takes the French name, the first brand and the small picture', () => {
    expect(toProduct(SKYR, product)).toMatchObject({
      name: 'Skyr nature',
      brand: 'Danone',
      servingG: 150,
      packageG: 450,
      alcoholPer100: 9.5,
      imageUrl: 'https://images.openfoodfacts.org/skyr-small.jpg',
    });
  });

  it('reads as zero the macros it leaves out', () => {
    expect(toProduct('1', { product_name: 'Eau', nutriments: { 'energy-kcal_100g': 0 } })).toMatchObject({
      kcalPer100: 0,
      proteinPer100: 0,
      sugarsPer100: null,
      imageUrl: null,
    });
  });

  it('falls back through the other pictures', () => {
    const { image_front_small_url: _, ...rest } = product;
    expect(toProduct('1', rest)?.imageUrl).toBe('https://images.openfoodfacts.org/skyr-front.jpg');
  });

  it('is none without a name or calories', () => {
    expect(toProduct('1', { nutriments: { 'energy-kcal_100g': 64 } })).toBeNull();
    expect(toProduct('1', { product_name: ' ', nutriments: { 'energy-kcal_100g': 64 } })).toBeNull();
    expect(toProduct('1', { product_name: 'Mystère' })).toBeNull();
  });

  it("is named in English by its English name, else the label's own, else not at all", () => {
    expect(toProduct('1', { ...product, product_name_en: 'Plain skyr' })?.nameEn).toBe('Plain skyr');
    expect(toProduct('1', product)?.nameEn).toBe('Skyr Nature');
    const { product_name: _, ...french } = product;
    expect(toProduct('1', french)).toMatchObject({ name: 'Skyr nature', nameEn: null });
  });

  it('has no weight when the one given makes no sense', () => {
    expect(toProduct('1', { ...product, serving_quantity: 'une pincée', product_quantity: -5 })).toMatchObject({
      servingG: null,
      packageG: null,
    });
  });

  it('keeps everything else when a field has the wrong type', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http } = source(() =>
          Response.json({ status: 1, product: { ...product, brands: 12, nova_group: 'four', labels_tags: 'x' } }),
        );
        const found = yield* fetchProduct(http, '1');
        expect(found).toMatchObject({ name: 'Skyr nature', brand: null, novaGroup: null, organic: false });
      }),
    ));

  it('sits on the shelves whose names are translated, narrowest first', () => {
    expect(shelvesOf(['en:spreads', 'en:sweet-spreads', 'en:Pâtes à tartiner'])).toEqual([
      'en:sweet-spreads',
      'en:spreads',
    ]);
  });
});

describe('better products off the same shelf', () => {
  const on = (grade: string, name: string, code: string, brands?: string) => ({
    code,
    product_name_fr: name,
    ...(brands === undefined ? {} : { brands }),
    nutriscore_grade: grade,
  });
  const names = (shelf: Parameters<typeof pickBetter>[0], grade: string) =>
    Arr.map(pickBetter(shelf, grade), ({ name }) => name);

  it('are rated better than the one in hand', () => {
    expect(names([on('e', 'Pâte à tartiner', '1'), on('b', 'Purée de noisettes', '2')], 'e')).toEqual([
      'Purée de noisettes',
    ]);
    expect(names([on('b', 'Autre', '1')], 'a')).toEqual([]);
  });

  it('come one a brand, whatever the barcodes and the spelling', () => {
    const shelf = [
      on('b', 'Cola sans sucres', '1', 'Bulle-Rouge'),
      on('b', 'Cola sans caféine', '2', 'Bulle Rouge'),
      on('a', 'Eau pétillante', '3', 'Source'),
      on('a', 'Eau pétillante', '4', 'Source'),
    ];
    expect(names(shelf, 'c')).toEqual(['Eau pétillante', 'Cola sans sucres']);
  });

  it('come best first, then by popularity, and never more than three', () => {
    const shelf = [on('c', 'Populaire', '1'), on('a', 'Excellent', '2'), on('c', 'Autre', '3'), on('c', 'Dernier', '4')];
    expect(names(shelf, 'e')).toEqual(['Excellent', 'Populaire', 'Autre']);
  });

  it('keep both names', () => {
    expect(toBetterProduct({ ...on('a', 'Mieux', '2'), product_name_en: 'Better' })).toMatchObject({
      name: 'Mieux',
      nameEn: 'Better',
    });
  });

  it('are looked for on the next shelf when one is refused, or holds a line that does not fit', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http, asked } = source(failing(503), () => Response.json({ products: [12, on('a', 'Mieux', '2')] }));
        const found = yield* fetchBetter(http, ['en:a', 'en:b'], 'c');
        expect(Arr.map(found, ({ barcode }) => barcode)).toEqual(['2']);
        expect(Arr.map(asked, ({ url }) => url.searchParams.get('categories_tags'))).toEqual(['en:a', 'en:b']);
      }),
    ));

  it('fail when a shelf answers with something that is not the API', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http } = source(() => new Response('<html>'));
        const failed = yield* fetchBetter(http, ['en:a', 'en:b'], 'c').pipe(Effect.flip);
        expect(failed._tag).toBe('OpenFoodFactsError');
      }),
    ));
});

describe('additives', () => {
  it('carry the verdict, and a name without its code', () => {
    const [facts] = toAdditiveFacts({
      'en:e250': {
        name: { en: 'E250 - Sodium nitrite' },
        efsa_evaluation_overexposure_risk: { en: 'en:high' },
        efsa_evaluation_adi: { en: '0.07' },
        efsa_evaluation_url: { en: 'https://efsa.example/e250' },
      },
    });
    expect(facts).toEqual({
      code: 'e250',
      name: 'Sodium nitrite',
      risk: 'high',
      adi: '0.07',
      sourceUrl: 'https://efsa.example/e250',
    });
  });

  it('nobody looked at again are unknown, which is not the absence of a risk', () => {
    const facts = toAdditiveFacts({
      'en:e171': {},
      'en:e951': { efsa_evaluation_overexposure_risk: { en: 'en:no' } },
    });
    expect(Arr.map(facts, ({ name, risk }) => [name, risk])).toEqual([
      ['E171', 'unknown'],
      ['E951', 'none'],
    ]);
  });

  it('are asked for at once, and a 404 there is an outage', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http, asked } = source(failing(404));
        const failed = yield* fetchAdditives(http, ['e250', 'e951']).pipe(Effect.flip);
        expect(failed._tag).toBe('OpenFoodFactsRefused');
        expect(asked[0]?.url.searchParams.get('tags')).toBe('en:e250,en:e951');
      }),
    ));
});

describe('a picture', () => {
  const SHOT = 'https://images.openfoodfacts.org/images/products/303/front_fr.12.200.jpg';
  const BYTES = new Uint8Array([1, 2, 3]);

  it.each([
    [false, 'https://static.openfoodfacts.org/images/products/303/front_fr.12.200.jpg'],
    [true, 'https://static.openfoodfacts.org/images/products/303/front_fr.12.full.jpg'],
  ])('comes from their fast host (in full: %p)', (full, address) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http, asked } = source(() => new Response(BYTES));
        const bytes = yield* fetchImage(http, SHOT, full);
        expect(bytes).toEqual(BYTES);
        expect(asked[0]?.url.href).toBe(address);
      }),
    ));

  it.each([
    'https://attacker.example/images/products/303/front_fr.12.200.jpg',
    'http://169.254.169.254/latest/meta-data',
    'https://attacker.example/https://images.openfoodfacts.org/x.jpg',
    'https://static.openfoodfacts.org.attacker.example/x.jpg',
  ])('is never fetched from %s', (address) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { http, asked } = source(() => new Response(BYTES));
        const bytes = yield* fetchImage(http, address, false);
        expect(bytes).toBeNull();
        expect(asked).toEqual([]);
      }),
    ));

  it.each([
    ['ok', 'gone', failing(404)],
    ['ok', 'empty', () => new Response(new Uint8Array())],
    ['error', 'refused', failing(503)],
  ] as const)('is none, and the call counts as %s, when it is %s', (outcome, _, answer) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const before = yield* countedAs(outcome, 'image');
        const bytes = yield* fetchImage(source(answer).http, SHOT, false);
        const after = yield* countedAs(outcome, 'image');
        expect(bytes).toBeNull();
        expect(after).toBe(before + 1);
      }),
    ));
});
