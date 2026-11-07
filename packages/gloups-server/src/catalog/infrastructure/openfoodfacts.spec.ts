import { describe, expect, it } from 'bun:test';
import { Effect, Schema } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { PrometheusMetrics } from 'effect/observability';
import { isValidBarcode } from '../domain/product';
import { OpenFoodFactsError, openFoodFactsJson, toCatalogProduct } from './openfoodfacts';

function answering(response: () => Response) {
  return HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, response())));
}

const answer = Schema.Struct({ status: Schema.Finite });

/** How many calls to Open Food Facts have ended this way so far. */
const countedAs = (outcome: 'ok' | 'error') =>
  Effect.map(PrometheusMetrics.format(), (metrics) => {
    const line = metrics
      .split('\n')
      .find(
        (one) =>
          one.startsWith('gloups_api_dependency_operations_total{') &&
          one.includes('provider="open-food-facts"') &&
          one.includes(`outcome="${outcome}"`),
      );
    return Number(line?.split(' ').at(-1) ?? 0);
  });

describe('openFoodFactsJson', () => {
  const ask = (client: HttpClient.HttpClient) =>
    Effect.runPromise(openFoodFactsJson(client, 'https://world.openfoodfacts.org/x', answer));

  it('reads the answer through its schema', async () => {
    expect(await ask(answering(() => Response.json({ status: 1, extra: true })))).toEqual({ status: 1 });
  });

  it.each([404, 429, 503])('reads a %i as having nothing', async (status) => {
    expect(await ask(answering(() => new Response('', { status })))).toBeNull();
  });

  it.each([429, 503])('counts a %i as a failed call, since the person cannot tell', async (status) => {
    const before = await Effect.runPromise(countedAs('error'));

    await ask(answering(() => new Response('', { status })));

    expect(await Effect.runPromise(countedAs('error'))).toBe(before + 1);
  });

  it('counts a barcode it does not know as a call that went well', async () => {
    const before = await Effect.runPromise(countedAs('ok'));

    await ask(answering(() => new Response('', { status: 404 })));

    expect(await Effect.runPromise(countedAs('ok'))).toBe(before + 1);
  });

  it.each([
    ['is not JSON', () => new Response('<html>')],
    ['does not fit', () => Response.json({ status: 'one' })],
  ])('fails when the answer %s', async (_, response) => {
    const failed = openFoodFactsJson(answering(response), 'https://world.openfoodfacts.org/x', answer);

    expect(await Effect.runPromise(Effect.flip(failed))).toBeInstanceOf(OpenFoodFactsError);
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
