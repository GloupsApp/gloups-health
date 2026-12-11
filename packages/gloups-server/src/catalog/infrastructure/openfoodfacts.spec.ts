import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Fiber, Option, Schema, String as Str } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { PrometheusMetrics } from 'effect/observability';
import { TestClock } from 'effect/testing';
import { isValidBarcode } from '../domain/product';
import {
  type OpenFoodFactsCall,
  OpenFoodFactsError,
  OpenFoodFactsRefused,
  fetchAlternatives,
  fetchProduct,
  openFoodFactsJson,
  toAlternative,
  toCatalogProduct,
} from './openfoodfacts';

function answering(response: () => Response) {
  return HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, response())));
}

const answer = Schema.Struct({ status: Schema.Finite });

/** How many calls to Open Food Facts have ended this way so far. */
const countedAs = (outcome: 'ok' | 'error') =>
  Effect.map(PrometheusMetrics.format(), (metrics) => {
    const line = Arr.findFirst(
      Str.split(metrics, '\n'),
      (one) =>
        Str.startsWith(one, 'gloups_api_dependency_operations_total{') &&
        Str.includes(one, 'provider="open-food-facts"') &&
        Str.includes(one, 'operation="product"') &&
        Str.includes(one, `outcome="${outcome}"`),
    );
    return Option.match(line, {
      onNone: () => 0,
      onSome: (found) => Number(Arr.lastNonEmpty(Str.split(found, ' '))),
    });
  });

describe('openFoodFactsJson', () => {
  const URL = 'https://world.openfoodfacts.org/x';
  const call = (client: HttpClient.HttpClient, operation: OpenFoodFactsCall = 'product') =>
    openFoodFactsJson(client, URL, answer, operation);
  const ask = (client: HttpClient.HttpClient) => call(client);
  const failure = (client: HttpClient.HttpClient, operation?: OpenFoodFactsCall) =>
    call(client, operation).pipe(Effect.flip);

  it('reads the answer through its schema', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const read = yield* ask(answering(() => Response.json({ status: 1, extra: true })));
        expect(read).toEqual({ status: 1 });
      }),
    ));

  it('reads a 404 on a product as having nothing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const read = yield* ask(answering(() => new Response('', { status: 404 })));
        expect(read).toBeNull();
      }),
    ));

  it('fails on a 404 anywhere else, since only a product can be missing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const answered = answering(() => new Response('', { status: 404 }));

        const failed = yield* failure(answered, 'additives');
        expect(failed).toBeInstanceOf(OpenFoodFactsRefused);
      }),
    ));

  it.each([429, 500, 503])('fails on a %i rather than reading it as an unknown barcode', (status) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failed = yield* failure(answering(() => new Response('', { status })));
        expect(failed).toBeInstanceOf(OpenFoodFactsRefused);
      }),
    ));

  it.each([429, 503])('counts a %i as a failed call', (status) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const before = yield* countedAs('error');

        yield* failure(answering(() => new Response('', { status })));

        const after = yield* countedAs('error');
        expect(after).toBe(before + 1);
      }),
    ));

  it('counts a barcode it does not know as a call that went well', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const before = yield* countedAs('ok');

        yield* ask(answering(() => new Response('', { status: 404 })));

        const after = yield* countedAs('ok');
        expect(after).toBe(before + 1);
      }),
    ));

  it.each([
    ['is not JSON', () => new Response('<html>')],
    ['does not fit', () => Response.json({ status: 'one' })],
    ['is an empty object', () => Response.json({})],
  ])('fails when the answer %s', (_, response) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failed = yield* failure(answering(response));
        expect(failed).toBeInstanceOf(OpenFoodFactsError);
      }),
    ));

  it.each([
    ['product', '2 seconds', '1 second'],
    ['shelf', '7 seconds', '1 second'],
  ] as const)('gives up on a %s call that never answers', (operation, before, after) => {
    const silent = HttpClient.make(() => Effect.never);
    return Effect.runPromise(
      Effect.gen(function* () {
        const asking = yield* call(silent, operation).pipe(Effect.flip, Effect.forkChild);
        yield* TestClock.adjust(before);
        const early = asking.pollUnsafe();
        yield* TestClock.adjust(after);
        return { early, late: yield* Fiber.join(asking) };
      }).pipe(
        Effect.provide(TestClock.layer()),
        Effect.map((seen) => {
          expect(seen.early).toBeUndefined();
          expect(seen.late).toBeInstanceOf(OpenFoodFactsError);
        }),
      ),
    );
  });
});

describe('isValidBarcode', () => {
  it('accepts the standard lengths', () => {
    expect(isValidBarcode('20000691')).toBe(true);
    expect(isValidBarcode('3033710065967')).toBe(true);
    expect(isValidBarcode('00012345678905')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isValidBarcode('123')).toBe(false);
    expect(isValidBarcode('30337100659')).toBe(false);
    expect(isValidBarcode('303371006596a')).toBe(false);
  });
});

describe('toCatalogProduct', () => {
  const product = {
    product_name: 'Skyr Nature',
    product_name_fr: 'Skyr nature',
    brands: 'Danone, Light & Free',
    nutriments: {
      'energy-kcal_100g': 64,
      proteins_100g: 11,
      carbohydrates_100g: 4,
      fat_100g: 0.2,
    },
    serving_quantity: 150,
    product_quantity: '450',
    image_front_small_url: 'https://images.openfoodfacts.org/skyr-small.jpg',
    image_front_url: 'https://images.openfoodfacts.org/skyr-front.jpg',
  };

  it('prefers the French name and the first brand', () => {
    const result = toCatalogProduct('3033710065967', product);
    expect(result?.name).toBe('Skyr nature');
    expect(result?.brand).toBe('Danone');
  });

  it('reads quantities whether they arrive as numbers or strings', () => {
    const result = toCatalogProduct('3033710065967', product);
    expect(result?.servingG).toBe(150);
    expect(result?.packageG).toBe(450);
  });

  it('defaults the missing macros to zero rather than dropping the product', () => {
    const result = toCatalogProduct('1', {
      product_name: 'Eau',
      nutriments: { 'energy-kcal_100g': 0 },
    });
    expect(result?.proteinPer100).toBe(0);
    expect(result?.kcalPer100).toBe(0);
  });

  it('prefers the small front image, which is all a thumbnail needs', () => {
    expect(toCatalogProduct('1', product)?.imageUrl).toBe(
      'https://images.openfoodfacts.org/skyr-small.jpg',
    );
  });

  it('falls back through the other images, then to nothing', () => {
    expect(
      toCatalogProduct('1', {
        product_name: 'Truc',
        nutriments: { 'energy-kcal_100g': 100 },
        image_url: 'https://images.openfoodfacts.org/truc.jpg',
      })?.imageUrl,
    ).toBe('https://images.openfoodfacts.org/truc.jpg');

    expect(
      toCatalogProduct('1', { product_name: 'Truc', nutriments: { 'energy-kcal_100g': 100 } })
        ?.imageUrl,
    ).toBeNull();
  });

  it('rejects a product with no name or no calories', () => {
    expect(toCatalogProduct('1', { nutriments: { 'energy-kcal_100g': 64 } })).toBeNull();
    expect(toCatalogProduct('1', { product_name: 'Mystère' })).toBeNull();
  });

  it('keeps the English name beside the French one', () => {
    const result = toCatalogProduct('1', { ...product, product_name_en: 'Plain skyr' });
    expect(result).toMatchObject({ name: 'Skyr nature', nameEn: 'Plain skyr' });
  });

  it("names it in English after the label's own name when there is no English one", () => {
    expect(toCatalogProduct('1', product)?.nameEn).toBe('Skyr Nature');
  });

  it('leaves English to the French name when it is the only one', () => {
    const { product_name: _, ...french } = product;
    expect(toCatalogProduct('1', french)).toMatchObject({ name: 'Skyr nature', nameEn: null });
  });

  it('ignores a quantity that makes no sense', () => {
    const result = toCatalogProduct('1', {
      product_name: 'Truc',
      nutriments: { 'energy-kcal_100g': 100 },
      serving_quantity: 'une pincée',
      product_quantity: -5,
    });
    expect(result?.servingG).toBeNull();
    expect(result?.packageG).toBeNull();
  });
});

describe('fetchAlternatives', () => {
  const better = { code: '2', product_name: 'Mieux', nutriscore_grade: 'a' };
  /** Each shelf in turn gets the next answer in line. */
  const shelves = (...answers: (() => Response)[]) => {
    let asked = 0;
    const client = HttpClient.make((request) =>
      Effect.sync(() => {
        const next = answers[Math.min(asked, answers.length - 1)];
        asked += 1;
        return HttpClientResponse.fromWeb(request, next?.() ?? new Response('', { status: 500 }));
      }),
    );
    return { client, asked: () => asked };
  };

  it('moves on to the next shelf when one is refused', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { client, asked } = shelves(
          () => new Response('', { status: 503 }),
          () => Response.json({ products: [better] }),
        );
        const found = yield* fetchAlternatives(['en:a', 'en:b'], 'c', client);

        expect(Arr.map(found, ({ barcode }) => barcode)).toEqual(['2']);
        expect(asked()).toBe(2);
      }),
    ));

  it('fails when a shelf answers with something that is not the API', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { client } = shelves(() => new Response('<html>'));
        const failed = yield* fetchAlternatives(['en:a', 'en:b'], 'c', client).pipe(Effect.flip);

        expect(failed).toBeInstanceOf(OpenFoodFactsError);
      }),
    ));
});

describe('toAlternative', () => {
  it('keeps both names of a better product', () => {
    expect(
      toAlternative({ code: '2', product_name_fr: 'Mieux', product_name_en: 'Better', nutriscore_grade: 'a' }),
    ).toMatchObject({ name: 'Mieux', nameEn: 'Better' });
  });
});

describe('fetchProduct', () => {
  it('fails on a product said to exist that does not come with it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const found = answering(() => Response.json({ status: 1 }));
        const failed = yield* fetchProduct('3017620422003', found).pipe(Effect.flip);

        expect(failed).toBeInstanceOf(OpenFoodFactsError);
      }),
    ));

  it('has nothing for a barcode it does not know', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const unknown = answering(() => Response.json({ status: 0 }, { status: 404 }));

        const found = yield* fetchProduct('3017620422003', unknown);
        expect(found).toBeNull();
      }),
    ));
});
