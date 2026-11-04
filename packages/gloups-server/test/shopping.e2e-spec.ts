import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { dayKey } from '@mioum/contracts';

describe('shopping list', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;
  let plannedId: string;

  const today = dayKey(new Date(), 'Europe/Paris');

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const signIn = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-shopping-1' });
    accessToken = signIn.body.accessToken;

    const planned = await request(app.getHttpServer())
      .post('/planned')
      .set('authorization', `Bearer ${accessToken}`)
      .send({
        date: today,
        mealType: 'dinner',
        title: 'Cabillaud, riz, haricots',
        totalKcal: 512,
        minutes: 25,
        ingredients: [
          { name: 'Cabillaud', quantity: '2 filets' },
          { name: 'Citron', quantity: null },
        ],
      });
    plannedId = planned.body.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-shopping-' } } });
    await app.close();
  });

  it('takes what a planned meal needs, once', async () => {
    const first = await request(app.getHttpServer())
      .post(`/shopping/planned/${plannedId}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(first.status).toBe(201);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.items[0].plannedDate).toBe(today);

    const again = await request(app.getHttpServer())
      .post(`/shopping/planned/${plannedId}`)
      .set('authorization', `Bearer ${accessToken}`);
    expect(again.body.items).toHaveLength(2);
  });

  it('ticks a line and empties only what is ticked', async () => {
    const list = await request(app.getHttpServer())
      .get('/shopping')
      .set('authorization', `Bearer ${accessToken}`);
    const id = list.body.items[0].id;

    const ticked = await request(app.getHttpServer())
      .patch(`/shopping/${id}`)
      .set('authorization', `Bearer ${accessToken}`)
      .send({ checked: true });
    expect(ticked.body.checked).toBe(true);

    await request(app.getHttpServer())
      .delete('/shopping?only=checked')
      .set('authorization', `Bearer ${accessToken}`)
      .expect(204);

    const left = await request(app.getHttpServer())
      .get('/shopping')
      .set('authorization', `Bearer ${accessToken}`);
    expect(left.body.items).toHaveLength(1);
    expect(left.body.items[0].checked).toBe(false);
  });

  it('takes a line typed by hand', async () => {
    const added = await request(app.getHttpServer())
      .post('/shopping')
      .set('authorization', `Bearer ${accessToken}`)
      .send({ name: 'Persil', quantity: null });
    expect(added.status).toBe(201);
    expect(added.body.plannedDate).toBeNull();
  });
});
