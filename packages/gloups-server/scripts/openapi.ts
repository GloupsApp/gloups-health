import { resolve } from 'node:path';
import { OpenApi } from 'effect/http-api';
import { GloupsApi } from '../src/http/api';

await Bun.write(
  resolve(import.meta.dir, '../openapi.json'),
  `${JSON.stringify(OpenApi.fromApi(GloupsApi), null, 2)}\n`,
);
