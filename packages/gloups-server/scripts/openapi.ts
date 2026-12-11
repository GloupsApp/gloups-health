import { BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Path, Schema } from 'effect';
import { OpenApi } from 'effect/http-api';
import { GloupsApi } from '../src/http/api';

const IndentedJson = Schema.fromJsonString(Schema.Unknown, { space: 2 });

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const json = yield* GloupsApi.pipe(OpenApi.fromApi, Schema.encodeEffect(IndentedJson));
  yield* fs.writeFileString(path.resolve(import.meta.dir, '../openapi.json'), `${json}\n`);
});

await main.pipe(Effect.provide(BunServices.layer), Effect.runPromise);
