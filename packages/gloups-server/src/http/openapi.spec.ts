import { BunServices } from '@effect/platform-bun';
import { describe, expect, it } from 'bun:test';
import { Effect, FileSystem, Path, Schema } from 'effect';
import { OpenApi } from 'effect/http-api';
import { GloupsApi } from './api';

const Json = Schema.fromJsonString(Schema.Unknown);

describe('the API documentation', () => {
  const generated = OpenApi.fromApi(GloupsApi);

  it('matches the endpoints', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const text = yield* fs.readFileString(path.resolve(import.meta.dir, '../../openapi.json'));
        const committed = yield* Schema.decodeEffect(Json)(text);
        // A round trip through JSON, as the committed file went through one.
        const encoded = yield* Schema.encodeEffect(Json)(generated);
        const expected = yield* Schema.decodeEffect(Json)(encoded);
        expect(committed).toEqual(expected);
      }).pipe(Effect.provide(BunServices.layer)),
    ));

  it('says which routes need a token', () => {
    expect(generated.paths['/favorites']?.get?.security).toEqual([{ bearer: [] }]);
    expect(generated.paths['/privacy']?.get?.security).toEqual([]);
  });

  it('describes what an endpoint answers', () => {
    const created = generated.paths['/favorites']?.post?.responses[201];
    expect(created?.content?.['application/json']?.schema).toMatchObject({ type: 'object' });
  });
});
