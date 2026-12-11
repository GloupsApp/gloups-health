/**
 * Downloads the overhead photo of every dish in photo-dataset.json that is not
 * on disk yet. The photos stay out of git:
 *   bun run --filter @gloups/server eval:photos
 */
import { BunServices } from '@effect/platform-bun';
import { Console, Effect, FileSystem, Path, Schema } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';
import { fromJson } from '../src/shared/domain/json';

const OVERHEAD = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/imagery/realsense_overhead';

class PhotoNotFetched extends Schema.TaggedError<PhotoNotFetched, { readonly brand: unique symbol }>()(
  'PhotoNotFetched',
  { message: Schema.String },
) {}

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(path.resolve(__dirname, 'photo-dataset.json'));
  const { cases } = (yield* fromJson(text)) as { cases: { id: string }[] };
  const folder = path.resolve(__dirname, 'photos');
  yield* fs.makeDirectory(folder, { recursive: true });

  for (const { id } of cases) {
    const target = path.resolve(folder, `${id}.png`);
    if (yield* fs.exists(target)) continue;

    const response = yield* HttpClient.get(`${OVERHEAD}/${id}/rgb.png`);
    if (response.status < 200 || response.status >= 300) {
      return yield* PhotoNotFetched.make({ message: `${id}: ${response.status}` });
    }
    const body = yield* response.arrayBuffer;
    yield* fs.writeFile(target, new Uint8Array(body));
    yield* Console.log(`${id} fetched`);
  }
});

await main.pipe(Effect.provide([BunServices.layer, FetchHttpClient.layer]), Effect.runPromise);
