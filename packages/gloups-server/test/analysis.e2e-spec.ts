import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Estimation } from '@mioum/contracts';
import { AppModule } from '../src/app.module';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgentService } from '../src/ai/agent.service';
import { AgentStub } from './agent-stub';
import { QuotaService } from '../src/quota/quota.service';

const estimation: Estimation = {
  title: 'Poulet curry, riz basmati',
  mealType: 'dinner',
  items: [
    { name: 'Riz basmati', quantity: 180, unit: 'g', grams: 180, ciqualCode: null, hidden: false, kcal: 240, proteinG: 5, carbG: 52, fatG: 0.5, fiberG: 1.2, alcoholG: 0, alternatives: [], confidence: 0.7 },
    { name: 'Poulet grillé', quantity: 120, unit: 'g', grams: 120, ciqualCode: null, hidden: false, kcal: 198, proteinG: 36, carbG: 0, fatG: 4.5, fiberG: 1.2, alcoholG: 0, alternatives: [], confidence: 0.8 },
    { name: 'Sauce curry coco', quantity: 2, unit: 'c. à s.', grams: 0, ciqualCode: null, hidden: false, kcal: 128, proteinG: 1, carbG: 4, fatG: 12, fiberG: 1.2, alcoholG: 0, alternatives: [], confidence: 0.5 },
  ],
  uncertainty: 0.11,
  notFood: false,
  scale: '',
};

describe('analysis', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let claude: AgentStub;
  let accessToken: string;
  let userId: string;

  beforeAll(async () => {
    claude = new AgentStub();
    claude.next = estimation;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AgentService)
      .useValue(claude)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-1' });
    accessToken = signIn.body.accessToken;
    userId = signIn.body.userId;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-analysis-' } } });
    await prisma.analysisCache.deleteMany({});
    await app.close();
  });

  const analyse = (text: string) =>
    request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text, eatenAt: '2026-09-10T19:20:00.000Z' });

  it('turns a sentence into a meal whose total matches its own items', async () => {
    const response = await analyse('poulet curry avec du riz').expect(201);

    expect(response.body.meal.title).toBe('Poulet curry, riz basmati');
    expect(response.body.meal.totalKcal).toBe(566);
    expect(response.body.meal.kcalLow).toBe(504);
    expect(response.body.meal.kcalHigh).toBe(628);
    expect(response.body.meal.items).toHaveLength(3);
    expect(response.body.meal.mealType).toBe('dinner');
    expect(response.body.cached).toBe(false);
  });

  it('spends one analysis of the free quota', async () => {
    const response = await analyse('deux oeufs sur le plat').expect(201);
    expect(response.body.quota.remaining).toBe(1);
  });

  it('asks again once the person has a history the prompt carries', async () => {
    // The first meal made the dish a habit, so the prompt is no longer the
    // one that was cached: the same words are a different question now.
    const before = claude.calls;
    const response = await analyse('poulet curry avec du riz').expect(201);

    expect(response.body.cached).toBe(false);
    expect(claude.calls).toBe(before + 1);
  });

  it('refuses once the daily quota is spent', async () => {
    const response = await analyse('une banane').expect(403);
    expect(response.body.code).toBe('quota_exhausted');
    expect(typeof response.body.resetsAt).toBe('string');
  });

  it('gives the attempt back when the model fails', async () => {
    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-2' });
    const token = signIn.body.accessToken;

    claude.failNext = true;
    await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'un plat qui va echouer' })
      .expect(500);

    const after = await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'un plat qui va marcher' })
      .expect(201);

    expect(after.body.quota.remaining).toBe(2);
  });

  it('files a breakfast noted at noon in the morning, beside the one already there', async () => {
    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-late' });
    const token = signIn.body.accessToken;

    const noon = new Date(2026, 8, 10, 12, 5, 0);
    const breakfast: Estimation = {
      ...estimation,
      title: 'Chocolat chaud, tartines',
      mealType: 'breakfast',
      items: [estimation.items[0]],
    };

    claude.next = breakfast;
    const first = await request(app.getHttpServer())
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${token}` })
      .send({ text: 'un chocolat chaud et deux tartines', eatenAt: noon.toISOString() })
      .expect(201);

    // Nothing known about this person's hours yet, so the usual breakfast hour.
    const placed = new Date(first.body.meal.eatenAt);
    expect(placed.getHours()).toBe(8);
    expect(first.body.meal.mealType).toBe('breakfast');

    claude.next = { ...breakfast, title: 'Un yaourt', items: [estimation.items[1]] };
    const second = await request(app.getHttpServer())
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${token}` })
      .send({ text: 'et un yaourt', eatenAt: new Date(2026, 8, 10, 12, 40, 0).toISOString() })
      .expect(201);

    // Its own meal, filed in the morning it belongs to: the screen groups the
    // two under one heading rather than the database folding them together.
    expect(second.body.meal.id).not.toBe(first.body.meal.id);
    expect(second.body.meal.mealType).toBe('breakfast');
    expect(new Date(second.body.meal.eatenAt).getHours()).toBeLessThan(11);

    claude.next = estimation;
  });

  it('stops the whole house at the ceiling, not at one person quota', async () => {
    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-house' });

    // One analysis already answered today, and a ceiling of one for everyone.
    await app.get(QuotaService).consume(signIn.body.userId);
    process.env.MIOUM_DAILY_ANALYSES_MAX = '1';

    try {
      await request(app.getHttpServer())
        .post('/analysis/text')
        .set({ Authorization: `Bearer ${signIn.body.accessToken}` })
        .send({ text: 'une pomme', eatenAt: new Date().toISOString() })
        .expect(503);
    } finally {
      delete process.env.MIOUM_DAILY_ANALYSES_MAX;
    }
  });

  it('rejects an empty description', async () => {
    await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: '' })
      .expect(400);
  });

  it('hands the model what this person already eats when the words match', async () => {
    // The quota tests above spent this account's free analyses.
    await prisma.user.update({ where: { id: userId }, data: { tier: 'PAID' } });
    await prisma.meal.create({
      data: {
        userId,
        eatenAt: new Date('2026-09-08T07:30:00.000Z'),
        mealType: 'BREAKFAST',
        source: 'TEXT',
        status: 'ANALYZED',
        title: 'Chocolat chaud au lait demi-écrémé',
        totalKcal: 188,
        kcalLow: 188,
        kcalHigh: 188,
        items: {
          create: [
            { name: 'Chocolat en poudre Nesquik', quantity: 20, unit: 'g', grams: 20, hidden: false, kcal: 78, proteinG: 2, carbG: 16, fatG: 1, fiberG: 1.5, alcoholG: 0, alternatives: [], confidence: 1, position: 0 },
          ],
        },
      },
    });

    await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: 'un chocolat chaud', eatenAt: '2026-09-10T07:30:00.000Z' })
      .expect(201);

    expect(claude.lastPrompt).toContain("Ce que cette personne mange d'habitude");
    expect(claude.lastPrompt).toContain('Chocolat en poudre Nesquik: 20 g, 78 kcal');
  });

  it('keeps one person habits out of another person estimate', async () => {
    const other = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-2' });

    await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${other.body.accessToken}`)
      .send({ text: 'un chocolat chaud', eatenAt: '2026-09-10T07:30:00.000Z' })
      .expect(201);

    expect(claude.lastPrompt).not.toContain('Nesquik');
  });

  it('lets two people share one answer when neither prompt carries anything personal', async () => {
    const other = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-3' });

    const before = claude.calls;
    const sentence = { text: 'une tranche de pain complet', eatenAt: '2026-09-11T16:00:00.000Z' };

    const first = await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(sentence)
      .expect(201);

    const second = await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${other.body.accessToken}`)
      .send(sentence)
      .expect(201);

    // One call for two people, and the same plate cannot come back at two
    // different figures.
    expect(claude.calls).toBe(before + 1);
    expect(second.body.cached).toBe(true);
    expect(second.body.meal.totalKcal).toBe(first.body.meal.totalKcal);
  });

  it('parts the two as soon as one of them has corrected something', async () => {
    await prisma.correction.create({
      data: { userId, text: 'mes tranches font 50 g' },
    });

    const before = claude.calls;
    await request(app.getHttpServer())
      .post('/analysis/text')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ text: 'une tranche de pain complet', eatenAt: '2026-09-11T16:00:00.000Z' })
      .expect(201);

    expect(claude.calls).toBe(before + 1);
  });
  it('replaces a cached answer the schema has outgrown', async () => {
    const fresh = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-analysis-stale' });
    const token = fresh.body.accessToken as string;

    const said = 'une part de tarte aux pommes tiede';
    await request(app.getHttpServer())
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${token}` })
      .send({ text: said })
      .expect(201);

    // A row written before the schema gained a field reads as a miss, and the
    // answer that replaces it has to be allowed to land on top of it.
    const row = await prisma.analysisCache.findFirstOrThrow({ orderBy: { createdAt: 'desc' } });
    const { scale, ...outdated } = row.result as Record<string, unknown>;
    void scale;
    await prisma.analysisCache.update({
      where: { hash: row.hash },
      data: { result: outdated as Prisma.InputJsonValue },
    });

    const again = await request(app.getHttpServer())
      .post('/analysis/text')
      .set({ Authorization: `Bearer ${token}` })
      .send({ text: said })
      .expect(201);

    expect(again.body.cached).toBe(false);
    expect(again.body.meal.totalKcal).toBeGreaterThan(0);
  });

});
