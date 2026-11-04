import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('auth', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { installationId: { startsWith: 'test-auth-' } } });
    await app.close();
  });

  it('creates a user on the first anonymous call', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-1' })
      .expect(201);

    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.refreshToken).toEqual(expect.any(String));
    expect(response.body.userId).toEqual(expect.any(String));
  });

  it('returns the same user for the same installation', async () => {
    const first = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-2' });
    const second = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-2' });

    expect(second.body.userId).toBe(first.body.userId);
  });

  it('exchanges a refresh token for a new pair', async () => {
    const created = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-3' });

    const refreshed = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: created.body.refreshToken })
      .expect(201);

    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    expect(refreshed.body.refreshToken).not.toBe(created.body.refreshToken);
  });

  it('refuses a refresh token that was already used', async () => {
    const created = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-4' });

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: created.body.refreshToken })
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: created.body.refreshToken })
      .expect(401);
  });

  it('rejects a body without an installation identifier', async () => {
    await request(app.getHttpServer()).post('/auth/anonymous').send({}).expect(400);
  });

  it('refuses a token whose account no longer exists', async () => {
    const created = await request(app.getHttpServer())
      .post('/auth/anonymous')
      .send({ installationId: 'test-auth-gone' });

    await prisma.user.delete({ where: { id: created.body.userId } });

    await request(app.getHttpServer())
      .get('/me')
      .set('Authorization', `Bearer ${created.body.accessToken}`)
      .expect(401);
  });

  it('refuses an unauthenticated call to a guarded route', async () => {
    await request(app.getHttpServer()).get('/days/2026-09-09').expect(401);
  });
});
