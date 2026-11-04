import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import request from 'supertest';

describe('health', () => {
  let app: TestApi;

  beforeAll(async () => {
    app = await startTestApi();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('answers on GET /health', async () => {
    const response = await request(app.url).get('/health').expect(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
});
