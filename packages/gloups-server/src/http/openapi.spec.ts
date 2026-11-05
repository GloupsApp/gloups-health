import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { OpenApi } from 'effect/http-api';
import { GloupsApi } from './api';

describe('the API documentation', () => {
  const generated = OpenApi.fromApi(GloupsApi);

  it('matches the endpoints', async () => {
    const committed: unknown = await Bun.file(resolve(import.meta.dir, '../../openapi.json')).json();
    expect(committed).toEqual(JSON.parse(JSON.stringify(generated)));
  });

  it('says which routes need a token', () => {
    expect(generated.paths['/favorites']?.get?.security).toEqual([{ bearer: [] }]);
    expect(generated.paths['/auth/anonymous']?.post?.security).toEqual([]);
  });

  it('describes what an endpoint answers', () => {
    const created = generated.paths['/favorites']?.post?.responses[201];
    expect(created?.content?.['application/json']?.schema).toMatchObject({ type: 'object' });
  });
});
