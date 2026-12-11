import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { makeTestApi, testEffect, type TestApi } from './test-api';
import { Array as Arr, DateTime, Effect, FileSystem, Option, Path, String as Str } from 'effect';
import { BunFileSystem, BunPath } from '@effect/platform-bun';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import type { Database } from '../src/db/database';
import { signIn } from './sign-in';

const SKYR = {
  status: 1,
  product: {
    product_name_fr: 'Skyr nature',
    brands: 'Danone',
    nutriments: {
      'energy-kcal_100g': 64,
      proteins_100g: 11,
      carbohydrates_100g: 4,
      fat_100g: 0.2,
      sugars_100g: 4,
      'saturated-fat_100g': 0.1,
      salt_100g: 0.05,
    },
    nutriscore_grade: 'a',
    nutriscore_score: -2,
    nova_group: 1,
    additives_tags: ['en:e250'],
    labels_tags: ['en:organic'],
    allergens_tags: ['en:milk'],
    ingredients_text_fr: 'Lait écrémé, ferments lactiques.',
    categories_tags: ['en:dairies', 'en:fermented-foods', 'en:skyr'],
    // The narrowest shelf holds nothing better, so the search walks outwards.
    serving_quantity: 150,
    product_quantity: '450',
    image_front_small_url: 'https://images.openfoodfacts.org/images/products/303/371/006/5967/front_fr.12.200.jpg',
  },
};

const DOWN = '9999999999994';

/** Named in both languages, so each reader gets their own from one stored row. */
const OATS = '5000000000017';
const OATS_ANSWER = {
  status: 1,
  product: {
    product_name: "Flocons d'avoine",
    product_name_fr: "Flocons d'avoine",
    product_name_en: 'Rolled oats',
    nutriments: { 'energy-kcal_100g': 370, proteins_100g: 13, carbohydrates_100g: 59, fat_100g: 7 },
  },
};

describe('catalog', () => {
  let app: TestApi;
  let db: Database['Service'];
  let accessToken: string;
  let calls = 0;
  const images: string[] = [];
  const sent: Headers[] = [];

  beforeAll(
    testEffect(function* () {
      calls = 0;
      const answer = (url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers));
        if (Str.endsWith(url, '.jpg')) {
          images.push(url);
          return new Response(new ArrayBuffer(64));
        }

        if (Str.includes(url, '/search')) {
          return Response.json({
            products: [
              {
                code: '1111111111111',
                product_name_fr: 'Skyr vanille',
                brands: 'Isey',
                nutriscore_grade: 'a',
                nova_group: 3,
                nutriments: { 'energy-kcal_100g': 72 },
              },
              // Refused: it is the very product being looked at.
              { code: '3033710065967', product_name_fr: 'Skyr nature', nutriscore_grade: 'a' },
            ],
          });
        }

        if (Str.includes(url, 'taxonomy')) {
          return Response.json({
            'en:e250': {
              name: { en: 'E250 - Sodium nitrite' },
              efsa_evaluation_overexposure_risk: { en: 'en:high' },
              efsa_evaluation_url: { en: 'https://efsa.example/e250' },
            },
          });
        }

        calls += 1;
        // Open Food Facts out of service for this one barcode.
        if (Str.includes(url, DOWN)) return new Response('', { status: 503 });
        if (Str.includes(url, OATS)) return Response.json(OATS_ANSWER);
        return Response.json(Str.includes(url, '3033710065967') ? SKYR : { status: 0 });
      };
      const openFoodFacts = ((input: string | URL, init?: RequestInit) =>
        Promise.resolve().then(() => answer(String(input), init))) as typeof fetch;

      app = yield* makeTestApi({ fetch: openFoodFacts });
      db = app.db;

      const session = yield* signIn(app.url, 'test-catalog-1');
      accessToken = session.body.accessToken;
    }),
  );

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(
        Effect.gen(function* () {
          yield* db.delete(tables.user).where(like(tables.user.email, 'test-catalog-%'));
          yield* db.delete(tables.product).where(eq(tables.product.barcode, '3033710065967'));
          yield* db.delete(tables.product).where(eq(tables.product.barcode, OATS));
          yield* db.delete(tables.additive).where(eq(tables.additive.code, 'e250'));
          yield* db.delete(tables.catalogEntry);
        }),
      ) ?? Effect.void;
    }),
  );

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  /** The skyr as Open Food Facts gives it, stored afresh whatever an earlier scenario did to the local copy. */
  const storedSkyr = Effect.fnUntraced(function* () {
    yield* db.delete(tables.product).where(eq(tables.product.barcode, '3033710065967'));
    yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);
  });

  it(
    'reads a product and suggests the portions people actually eat',
    testEffect(function* () {
      const response = yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

      expect(response.body.name).toBe('Skyr nature');
      expect(response.body.brand).toBe('Danone');
      expect(response.body.portions.map((p: { grams: number }) => p.grams)).toEqual([100, 150, 225, 450]);
    }),
  );

  it(
    'names a shared product in the language of each request',
    testEffect(function* () {
      const english = yield* request(app.url)
        .get(`/catalog/barcode/${OATS}`)
        .set({ ...auth(), 'Accept-Language': 'en' })
        .expect(200);
      const before = calls;
      const french = yield* request(app.url)
        .get(`/catalog/barcode/${OATS}`)
        .set({ ...auth(), 'Accept-Language': 'fr' })
        .expect(200);

      expect(english.body.name).toBe('Rolled oats');
      expect(french.body.name).toBe("Flocons d'avoine");
      expect(calls).toBe(before);
      const [row] = yield* db.select().from(tables.product).where(eq(tables.product.barcode, OATS));
      expect(row).toMatchObject({ name: "Flocons d'avoine", nameEn: 'Rolled oats' });
    }),
  );

  it(
    'serves the second lookup from the local copy',
    testEffect(function* () {
      yield* storedSkyr();
      const before = calls;
      yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

      expect(calls).toBe(before);
    }),
  );

  it(
    'logs an exact meal with no range and no tokens spent',
    testEffect(function* () {
      const response = yield* request(app.url)
        .post('/catalog/log')
        .set(auth())
        .send({ barcode: '3033710065967', grams: 150, eatenAt: '2026-09-10T16:00:00.000Z' })
        .expect(201);

      expect(response.body.meal.totalKcal).toBe(96);
      expect(response.body.meal.kcalLow).toBe(96);
      expect(response.body.meal.kcalHigh).toBe(96);
      expect(response.body.meal.proteinG).toBe(16.5);
      expect(response.body.meal.source).toBe('barcode');
      expect(response.body.meal.items[0].name).toBe('Skyr nature (Danone)');
    }),
  );

  it(
    'answers not found for a barcode Open Food Facts does not know',
    testEffect(function* () {
      yield* request(app.url).get('/catalog/barcode/0000000000000').set(auth()).expect(404);
    }),
  );

  it(
    'tells Open Food Facts who is asking, and nothing of our traces',
    testEffect(function* () {
      yield* request(app.url).get('/catalog/barcode/0000000000000').set(auth()).expect(404);

      const headers = Option.getOrUndefined(Arr.last(sent));
      expect(headers?.get('user-agent')).toBe('Gloups/0.1 (hello@gloups.app)');
      expect(headers?.has('traceparent')).toBe(false);
      expect(headers?.has('b3')).toBe(false);
    }),
  );

  it(
    'says it could not tell, rather than not found, when Open Food Facts is down',
    testEffect(function* () {
      const response = yield* request(app.url).get(`/catalog/barcode/${DOWN}`).set(auth()).expect(503);

      expect(response.body.code).toBe('catalog_unavailable');
    }),
  );

  it(
    'logs nothing and answers 503 for a scan made while Open Food Facts is down',
    testEffect(function* () {
      yield* request(app.url)
        .post('/catalog/log')
        .set(auth())
        .send({ barcode: DOWN, grams: 100, requestId: 'scan-while-down' })
        .expect(503);

      const kept = yield* db.select().from(tables.meal).where(eq(tables.meal.requestId, 'scan-while-down'));
      expect(kept).toEqual([]);
    }),
  );

  it(
    'answers from the French export when Open Food Facts cannot',
    testEffect(function* () {
      yield* db.insert(tables.catalogEntry).values({
        barcode: '3760020507350',
        name: 'Pur beurre de cacahuète',
        brand: 'Michel et Augustin',
        kcal: 628,
        protein: 25,
        carb: 12,
        fat: 52,
        grade: 'c',
      });

      const response = yield* request(app.url).get('/catalog/barcode/3760020507350').set(auth()).expect(200);

      expect(response.body.name).toBe('Pur beurre de cacahuète');
      expect(response.body.kcalPer100).toBe(628);
    }),
  );

  it(
    'finds products by name, one line per jar',
    testEffect(function* () {
      yield* db.insert(tables.catalogEntry).values([
        { barcode: '1000000000001', name: 'Nutella', brand: 'Ferrero', kcal: 539, grade: 'e', nova: 4 },
        { barcode: '1000000000002', name: 'Nutella', brand: 'Ferrero', kcal: 539 },
        { barcode: '1000000000003', name: 'Nutella biscuits sachet de 10', brand: 'Ferrero', kcal: 534 },
        { barcode: '1000000000004', name: 'Nutella', brand: 'Ferrero', kcal: 0 },
      ]);

      const response = yield* request(app.url).get('/catalog/search?q=nutella').set(auth()).expect(200);

      const names = response.body.products.map((product: { name: string }) => product.name);
      expect(names).toEqual(['Nutella', 'Nutella biscuits sachet de 10']);
      expect(response.body.products[0].novaGroup).toBe(4);
    }),
  );

  it(
    'refuses a search too short to mean anything',
    testEffect(function* () {
      yield* request(app.url).get('/catalog/search?q=n').set(auth()).expect(400);
    }),
  );

  it(
    'rejects something that is not a barcode',
    testEffect(function* () {
      yield* request(app.url).get('/catalog/barcode/abc').set(auth()).expect(400);
    }),
  );

  it(
    'keeps the packaging shot on the meal a barcode produced',
    testEffect(function* () {
      const logged = yield* request(app.url)
        .post('/catalog/log')
        .set(auth())
        .send({ barcode: '3033710065967', grams: 150, eatenAt: '2026-09-10T10:00:00.000Z' })
        .expect(201);

      expect(logged.body.meal.hasPhoto).toBe(true);

      yield* request(app.url)
        .get(`/meals/${logged.body.meal.id}/photo`)
        .set(auth())
        .expect(200)
        .expect('content-type', 'image/jpeg');
    }),
  );

  it(
    'serves the packaging full size when asked',
    testEffect(function* () {
      // The image address comes from the stored product.
      yield* storedSkyr();
      // A cut kept by an earlier run would be served without asking Open Food Facts again.
      yield* Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* fs.remove(path.resolve(app.env.GLOUPS_CATALOG_DIR, 'images', '3033710065967.full.jpg'), { force: true });
      }).pipe(Effect.provide([BunFileSystem.layer, BunPath.layer]), Effect.orDie);

      yield* request(app.url)
        .get('/catalog/image/3033710065967?size=full')
        .expect(200)
        .expect('content-type', 'image/jpeg');

      expect(images).toContain(
        'https://static.openfoodfacts.org/images/products/303/371/006/5967/front_fr.12.full.jpg',
      );
    }),
  );

  it(
    'rates a product and says which additive held it back',
    testEffect(function* () {
      yield* storedSkyr();
      const response = yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

      // Clean nutrition, unprocessed and organic, but the EFSA flags the nitrite.
      expect(response.body.score).toMatchObject({ value: 49, band: 'poor', cappedBy: 'e250' });
      expect(response.body.additiveFacts).toEqual([
        {
          code: 'e250',
          name: 'Sodium nitrite',
          risk: 'high',
          adi: null,
          sourceUrl: 'https://efsa.example/e250',
        },
      ]);
    }),
  );

  it(
    'keeps the EFSA verdict rather than asking for it on every scan',
    testEffect(function* () {
      yield* storedSkyr();
      yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

      const stored = yield* Effect.map(db.query.additive.findFirst({ where: { code: 'e250' } }), (row) => row ?? null);
      expect(stored?.risk).toBe('high');
    }),
  );

  it(
    'goes back to the source for a row written before the health fields existed',
    testEffect(function* () {
      yield* storedSkyr();
      const now = yield* DateTime.now;
      yield* db
        .update(tables.product)
        .set({ version: 0, nutriscoreGrade: null, novaGroup: null, fetchedAt: DateTime.toDateUtc(now) })
        .where(eq(tables.product.barcode, '3033710065967'));

      const before = calls;
      const response = yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

      expect(calls).toBe(before + 1);
      expect(response.body.score).not.toBeNull();
    }),
  );

  it(
    'reads the nutrients against the official thresholds',
    testEffect(function* () {
      yield* storedSkyr();
      const response = yield* request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

      const nutrients = response.body.nutrients as { key: string; level: string; tone: string }[];
      const nutrient = (key: string) => Option.getOrUndefined(Arr.findFirst(nutrients, (one) => one.key === key));
      expect(nutrient('salt')).toMatchObject({ level: 'low', tone: 'good' });
      expect(nutrient('protein')).toMatchObject({ tone: 'good' });
    }),
  );

  it(
    'suggests better products from the same shelf, never the product itself',
    testEffect(function* () {
      yield* storedSkyr();
      // A product already rated A has nothing better to point at, so knock it down.
      yield* db.update(tables.product).set({ nutriscoreGrade: 'c' }).where(eq(tables.product.barcode, '3033710065967'));

      const response = yield* request(app.url)
        .get('/catalog/barcode/3033710065967/alternatives')
        .set(auth())
        .expect(200);

      expect(response.body).toEqual([
        {
          barcode: '1111111111111',
          name: 'Skyr vanille',
          brand: 'Isey',
          nutriscoreGrade: 'a',
          novaGroup: 3,
          kcalPer100: 72,
          imageUrl: null,
        },
      ]);
    }),
  );

  it(
    'has nothing to suggest for a product already at the top',
    testEffect(function* () {
      yield* storedSkyr();
      yield* db.update(tables.product).set({ nutriscoreGrade: 'a' }).where(eq(tables.product.barcode, '3033710065967'));

      const response = yield* request(app.url)
        .get('/catalog/barcode/3033710065967/alternatives')
        .set(auth())
        .expect(200);

      expect(response.body).toHaveLength(0);
    }),
  );
});
