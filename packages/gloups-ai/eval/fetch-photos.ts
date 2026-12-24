/**
 * Downloads the overhead photo of every dish of photo-dataset.json that is not
 * on disk yet, 25 MB in all:
 *
 *   bun eval/fetch-photos.ts
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientResponse } from 'effect/http';

import dataset from './photo-dataset.json';
import { photoOf, photosFolder } from './photos.ts';

const OVERHEAD = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/imagery/realsense_overhead';

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const folder = yield* photosFolder;
  yield* fs.makeDirectory(folder, { recursive: true });

  for (const { id } of dataset.cases) {
    const target = yield* photoOf(id);
    if (yield* fs.exists(target)) continue;
    const photo = yield* HttpClient.get(`${OVERHEAD}/${id}/rgb.png`).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.arrayBuffer),
    );
    yield* fs.writeFile(target, new Uint8Array(photo));
    yield* Console.log(`${id} fetched`);
  }
});

main.pipe(Effect.provide([BunServices.layer, FetchHttpClient.layer]), BunRuntime.runMain);
