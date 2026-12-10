import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { request } from './http';
import type { Database } from '../src/db/database';
import { signInAs } from './sign-in';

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

  beforeAll(async () => {
    calls = 0;
    const openFoodFacts = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      sent.push(new Headers(init?.headers));
      if (url.endsWith('.jpg')) {
        images.push(url);
        return new Response(new ArrayBuffer(64));
      }

      if (url.includes('/search')) {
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

      if (url.includes('taxonomy')) {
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
      if (url.includes(DOWN)) return new Response('', { status: 503 });
      if (url.includes(OATS)) return Response.json(OATS_ANSWER);
      return Response.json(url.includes('3033710065967') ? SKYR : { status: 0 });
    }) as typeof fetch;

    app = await startTestApi(undefined, {}, openFoodFacts);
    db = app.db;

    const signIn = await signInAs(app.url, 'test-catalog-1');
    accessToken = signIn.body.accessToken;
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-catalog-%')));
      await Effect.runPromise(db.delete(tables.product).where(eq(tables.product.barcode, '3033710065967')));
      await Effect.runPromise(db.delete(tables.product).where(eq(tables.product.barcode, OATS)));
      await Effect.runPromise(db.delete(tables.additive).where(eq(tables.additive.code, 'e250')));
      await Effect.runPromise(db.delete(tables.catalogEntry));
    });
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  /** The skyr as Open Food Facts gives it, stored afresh whatever an earlier scenario did to the local copy. */
  const storedSkyr = async () => {
    await Effect.runPromise(db.delete(tables.product).where(eq(tables.product.barcode, '3033710065967')));
    await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);
  };

  it('reads a product and suggests the portions people actually eat', async () => {
    const response = await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

    expect(response.body.name).toBe('Skyr nature');
    expect(response.body.brand).toBe('Danone');
    expect(response.body.portions.map((p: { grams: number }) => p.grams)).toEqual([100, 150, 225, 450]);
  });

  it('names a shared product in the language of each request', async () => {
    const english = await request(app.url)
      .get(`/catalog/barcode/${OATS}`)
      .set({ ...auth(), 'Accept-Language': 'en' })
      .expect(200);
    const before = calls;
    const french = await request(app.url)
      .get(`/catalog/barcode/${OATS}`)
      .set({ ...auth(), 'Accept-Language': 'fr' })
      .expect(200);

    expect(english.body.name).toBe('Rolled oats');
    expect(french.body.name).toBe("Flocons d'avoine");
    expect(calls).toBe(before);
    const [row] = await Effect.runPromise(db.select().from(tables.product).where(eq(tables.product.barcode, OATS)));
    expect(row).toMatchObject({ name: "Flocons d'avoine", nameEn: 'Rolled oats' });
  });

  it('serves the second lookup from the local copy', async () => {
    await storedSkyr();
    const before = calls;
    await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

    expect(calls).toBe(before);
  });

  it('logs an exact meal with no range and no tokens spent', async () => {
    const response = await request(app.url)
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
  });

  it('answers not found for a barcode Open Food Facts does not know', async () => {
    await request(app.url).get('/catalog/barcode/0000000000000').set(auth()).expect(404);
  });

  it('tells Open Food Facts who is asking, and nothing of our traces', async () => {
    await request(app.url).get('/catalog/barcode/0000000000000').set(auth()).expect(404);

    const headers = sent.at(-1);
    expect(headers?.get('user-agent')).toBe('Gloups/0.1 (hello@gloups.app)');
    expect(headers?.has('traceparent')).toBe(false);
    expect(headers?.has('b3')).toBe(false);
  });

  it('says it could not tell, rather than not found, when Open Food Facts is down', async () => {
    const response = await request(app.url).get(`/catalog/barcode/${DOWN}`).set(auth()).expect(503);

    expect(response.body.code).toBe('catalog_unavailable');
  });

  it('logs nothing and answers 503 for a scan made while Open Food Facts is down', async () => {
    await request(app.url)
      .post('/catalog/log')
      .set(auth())
      .send({ barcode: DOWN, grams: 100, requestId: 'scan-while-down' })
      .expect(503);

    const kept = await Effect.runPromise(db.select().from(tables.meal).where(eq(tables.meal.requestId, 'scan-while-down')));
    expect(kept).toEqual([]);
  });

  it('answers from the French export when Open Food Facts cannot', async () => {
    await Effect.runPromise(
      db.insert(tables.catalogEntry).values({
        barcode: '3760020507350',
        name: 'Pur beurre de cacahuète',
        brand: 'Michel et Augustin',
        kcal: 628,
        protein: 25,
        carb: 12,
        fat: 52,
        grade: 'c',
      }),
    );

    const response = await request(app.url).get('/catalog/barcode/3760020507350').set(auth()).expect(200);

    expect(response.body.name).toBe('Pur beurre de cacahuète');
    expect(response.body.kcalPer100).toBe(628);
  });

  it('finds products by name, one line per jar', async () => {
    await Effect.runPromise(
      db.insert(tables.catalogEntry).values([
        { barcode: '1000000000001', name: 'Nutella', brand: 'Ferrero', kcal: 539, grade: 'e', nova: 4 },
        { barcode: '1000000000002', name: 'Nutella', brand: 'Ferrero', kcal: 539 },
        { barcode: '1000000000003', name: 'Nutella biscuits sachet de 10', brand: 'Ferrero', kcal: 534 },
        { barcode: '1000000000004', name: 'Nutella', brand: 'Ferrero', kcal: 0 },
      ]),
    );

    const response = await request(app.url).get('/catalog/search?q=nutella').set(auth()).expect(200);

    const names = response.body.products.map((product: { name: string }) => product.name);
    expect(names).toEqual(['Nutella', 'Nutella biscuits sachet de 10']);
    expect(response.body.products[0].novaGroup).toBe(4);
  });

  it('refuses a search too short to mean anything', async () => {
    await request(app.url).get('/catalog/search?q=n').set(auth()).expect(400);
  });

  it('rejects something that is not a barcode', async () => {
    await request(app.url).get('/catalog/barcode/abc').set(auth()).expect(400);
  });

  it('keeps the packaging shot on the meal a barcode produced', async () => {
    const logged = await request(app.url)
      .post('/catalog/log')
      .set(auth())
      .send({ barcode: '3033710065967', grams: 150, eatenAt: '2026-09-10T10:00:00.000Z' })
      .expect(201);

    expect(logged.body.meal.hasPhoto).toBe(true);

    await request(app.url)
      .get(`/meals/${logged.body.meal.id}/photo`)
      .set(auth())
      .expect(200)
      .expect('content-type', 'image/jpeg');
  });

  it('serves the packaging full size when asked', async () => {
    // The image address comes from the stored product.
    await storedSkyr();
    // A cut kept by an earlier run would be served without asking Open Food Facts again.
    await rm(resolve(app.env.GLOUPS_CATALOG_DIR, 'images', '3033710065967.full.jpg'), { force: true });

    await request(app.url)
      .get('/catalog/image/3033710065967?size=full')
      .expect(200)
      .expect('content-type', 'image/jpeg');

    expect(images).toContain('https://static.openfoodfacts.org/images/products/303/371/006/5967/front_fr.12.full.jpg');
  });

  it('rates a product and says which additive held it back', async () => {
    await storedSkyr();
    const response = await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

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
  });

  it('keeps the EFSA verdict rather than asking for it on every scan', async () => {
    await storedSkyr();
    await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

    const stored = await Effect.runPromise(
      Effect.map(db.query.additive.findFirst({ where: { code: 'e250' } }), (row) => row ?? null),
    );
    expect(stored?.risk).toBe('high');
  });

  it('goes back to the source for a row written before the health fields existed', async () => {
    await storedSkyr();
    await Effect.runPromise(
      db
        .update(tables.product)
        .set({ version: 0, nutriscoreGrade: null, novaGroup: null, fetchedAt: new Date() })
        .where(eq(tables.product.barcode, '3033710065967')),
    );

    const before = calls;
    const response = await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

    expect(calls).toBe(before + 1);
    expect(response.body.score).not.toBeNull();
  });

  it('reads the nutrients against the official thresholds', async () => {
    await storedSkyr();
    const response = await request(app.url).get('/catalog/barcode/3033710065967').set(auth()).expect(200);

    const nutrients = response.body.nutrients as { key: string; level: string; tone: string }[];
    expect(nutrients.find((one) => one.key === 'salt')).toMatchObject({ level: 'low', tone: 'good' });
    expect(nutrients.find((one) => one.key === 'protein')).toMatchObject({ tone: 'good' });
  });

  it('suggests better products from the same shelf, never the product itself', async () => {
    await storedSkyr();
    // A product already rated A has nothing better to point at, so knock it down.
    await Effect.runPromise(
      db.update(tables.product).set({ nutriscoreGrade: 'c' }).where(eq(tables.product.barcode, '3033710065967')),
    );

    const response = await request(app.url).get('/catalog/barcode/3033710065967/alternatives').set(auth()).expect(200);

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
  });

  it('has nothing to suggest for a product already at the top', async () => {
    await storedSkyr();
    await Effect.runPromise(
      db.update(tables.product).set({ nutriscoreGrade: 'a' }).where(eq(tables.product.barcode, '3033710065967')),
    );

    const response = await request(app.url).get('/catalog/barcode/3033710065967/alternatives').set(auth()).expect(200);

    expect(response.body).toHaveLength(0);
  });
});
