import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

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

describe('catalog', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;
  let calls = 0;
  const images: string[] = [];

  beforeAll(async () => {
    calls = 0;
    global.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('.jpg')) {
        images.push(url);
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(64) } as Response;
      }

      if (url.includes('/search')) {
        return {
          ok: true,
          json: async () => ({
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
          }),
        } as Response;
      }

      if (url.includes('taxonomy')) {
        return {
          ok: true,
          json: async () => ({
            'en:e250': {
              name: { en: 'E250 - Sodium nitrite' },
              efsa_evaluation_overexposure_risk: { en: 'en:high' },
              efsa_evaluation_url: { en: 'https://efsa.example/e250' },
            },
          }),
        } as Response;
      }

      calls += 1;
      const found = url.includes('3033710065967');
      return {
        ok: true,
        json: async () => (found ? SKYR : { status: 0 }),
      } as Response;
    }) as typeof fetch;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-catalog-1' });
    accessToken = signIn.body.accessToken;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-catalog-' } } });
    await prisma.product.deleteMany({ where: { barcode: '3033710065967' } });
    await prisma.additive.deleteMany({ where: { code: 'e250' } });
    await prisma.catalogEntry.deleteMany({});
    await app.close();
  });

  const auth = () => ({ Authorization: `Bearer ${accessToken}` });

  it('reads a product and suggests the portions people actually eat', async () => {
    const response = await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967')
      .set(auth())
      .expect(200);

    expect(response.body.name).toBe('Skyr nature');
    expect(response.body.brand).toBe('Danone');
    expect(response.body.portions.map((p: { grams: number }) => p.grams)).toEqual([100, 150, 225, 450]);
  });

  it('serves the second lookup from the local copy', async () => {
    const before = calls;
    await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967')
      .set(auth())
      .expect(200);

    expect(calls).toBe(before);
  });

  it('logs an exact meal with no range and no tokens spent', async () => {
    const response = await request(app.getHttpServer())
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
    await request(app.getHttpServer())
      .get('/catalog/barcode/0000000000000')
      .set(auth())
      .expect(404);
  });

  it('answers from the French export when Open Food Facts cannot', async () => {
    await prisma.catalogEntry.create({
      data: { barcode: '3760020507350', name: 'Pur beurre de cacahuète', brand: 'Michel et Augustin', kcal: 628, protein: 25, carb: 12, fat: 52, grade: 'c' },
    });

    const response = await request(app.getHttpServer())
      .get('/catalog/barcode/3760020507350')
      .set(auth())
      .expect(200);

    expect(response.body.name).toBe('Pur beurre de cacahuète');
    expect(response.body.kcalPer100).toBe(628);
  });

  it('finds products by name, one line per jar', async () => {
    await prisma.catalogEntry.createMany({
      data: [
        { barcode: '1000000000001', name: 'Nutella', brand: 'Ferrero', kcal: 539, grade: 'e', nova: 4 },
        { barcode: '1000000000002', name: 'Nutella', brand: 'Ferrero', kcal: 539 },
        { barcode: '1000000000003', name: 'Nutella biscuits sachet de 10', brand: 'Ferrero', kcal: 534 },
        { barcode: '1000000000004', name: 'Nutella', brand: 'Ferrero', kcal: 0 },
      ],
    });

    const response = await request(app.getHttpServer())
      .get('/catalog/search?q=nutella')
      .set(auth())
      .expect(200);

    const names = response.body.products.map((product: { name: string }) => product.name);
    expect(names).toEqual(['Nutella', 'Nutella biscuits sachet de 10']);
    expect(response.body.products[0].novaGroup).toBe(4);
  });

  it('refuses a search too short to mean anything', async () => {
    await request(app.getHttpServer()).get('/catalog/search?q=n').set(auth()).expect(400);
  });

  it('rejects something that is not a barcode', async () => {
    await request(app.getHttpServer()).get('/catalog/barcode/abc').set(auth()).expect(400);
  });

  it('keeps the packaging shot on the meal a barcode produced', async () => {
    const logged = await request(app.getHttpServer())
      .post('/catalog/log')
      .set(auth())
      .send({ barcode: '3033710065967', grams: 150, eatenAt: '2026-09-10T10:00:00.000Z' })
      .expect(201);

    expect(logged.body.meal.hasPhoto).toBe(true);

    await request(app.getHttpServer())
      .get(`/meals/${logged.body.meal.id}/photo`)
      .set(auth())
      .expect(200)
      .expect('content-type', 'image/jpeg');
  });

  it('serves the packaging full size when asked', async () => {
    // A cut kept by an earlier run would be served without asking Open Food Facts again.
    await rm(resolve(process.env.MIOUM_CATALOG_DIR ?? '.catalog', 'images', '3033710065967.full.jpg'), { force: true });

    await request(app.getHttpServer())
      .get('/catalog/image/3033710065967?size=full')
      .expect(200)
      .expect('content-type', 'image/jpeg');

    expect(images).toContain(
      'https://static.openfoodfacts.org/images/products/303/371/006/5967/front_fr.12.full.jpg',
    );
  });

  it('rates a product and says which additive held it back', async () => {
    const response = await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967')
      .set(auth())
      .expect(200);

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
    await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967')
      .set(auth())
      .expect(200);

    const stored = await prisma.additive.findUnique({ where: { code: 'e250' } });
    expect(stored?.risk).toBe('high');
  });

  it('goes back to the source for a row written before the health fields existed', async () => {
    await prisma.product.update({
      where: { barcode: '3033710065967' },
      data: { version: 0, nutriscoreGrade: null, novaGroup: null, fetchedAt: new Date() },
    });

    const before = calls;
    const response = await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967')
      .set(auth())
      .expect(200);

    expect(calls).toBe(before + 1);
    expect(response.body.score).not.toBeNull();
  });

  it('reads the nutrients against the official thresholds', async () => {
    const response = await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967')
      .set(auth())
      .expect(200);

    const nutrients = response.body.nutrients as { key: string; level: string; tone: string }[];
    expect(nutrients.find((one) => one.key === 'salt')).toMatchObject({ level: 'low', tone: 'good' });
    expect(nutrients.find((one) => one.key === 'protein')).toMatchObject({ tone: 'good' });
  });

  it('suggests better products from the same shelf, never the product itself', async () => {
    // A product already rated A has nothing better to point at, so knock it down.
    await prisma.product.update({
      where: { barcode: '3033710065967' },
      data: { nutriscoreGrade: 'c' },
    });

    const response = await request(app.getHttpServer())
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
  });

  it('has nothing to suggest for a product already at the top', async () => {
    await prisma.product.update({
      where: { barcode: '3033710065967' },
      data: { nutriscoreGrade: 'a' },
    });

    const response = await request(app.getHttpServer())
      .get('/catalog/barcode/3033710065967/alternatives')
      .set(auth())
      .expect(200);

    expect(response.body).toHaveLength(0);
  });
});
