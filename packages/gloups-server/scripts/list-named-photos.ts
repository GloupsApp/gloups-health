/**
 * Writes the list `purge-orphan-photos.ts` reads: when the meals were read, then
 * every photo key that anyone's meal names, or a plate still being read. The
 * keys are written as the meals hold them, those from before the rebuild too.
 *
 *   bun packages/gloups-server/scripts/list-named-photos.ts --file named.txt [--api <address>]
 *
 * Reads GLOUPS_OWNER_SECRET, which the API must have been deployed with. A
 * photo left out would be deleted, so a list that cannot be whole is not
 * written at all.
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Array as Arr, Config, Console, DateTime, Effect, FileSystem, HashSet, Layer, Order, Schema } from 'effect';
import { Command, Flag } from 'effect/cli';
import { HttpApiClient } from 'effect/http-api';
import { NamedPhotosApi } from '../src/Photos/NamedPhotos.ts';
import { PROD_API_URL } from '../src/Settings.ts';
import { ownerClient } from './owner-client.ts';

class ListRefused extends Schema.TaggedError<ListRefused, { readonly brand: unique symbol }>()('ListRefused', {
  message: Schema.String,
}) {}

/** A month reads up to 31 days. */
const MONTHS_AT_ONCE = 4;

const list = Effect.fn('list')(function* (options: { readonly api: string; readonly file: string }) {
  const fs = yield* FileSystem.FileSystem;
  const secret = yield* Config.Redacted('GLOUPS_OWNER_SECRET');
  const http = yield* secret.pipe(ownerClient, Layer.build);
  const api = yield* HttpApiClient.make(NamedPhotosApi, { baseUrl: options.api }).pipe(Effect.provideContext(http));
  // Before the first meal is read: a photo sent since may be missing here.
  const readAt = yield* DateTime.now;

  const readAll = Effect.gen(function* () {
    const people = yield* api.named.people();
    if (people.length === 0) return yield* ListRefused.make({ message: `${options.api} knows nobody. No list was written.` });
    const months = yield* Effect.forEach(
      people,
      (person) =>
        Effect.map(api.named.months({ params: { person } }), Arr.map((month) => ({ person, month }))),
      { concurrency: MONTHS_AT_ONCE },
    );
    const keys = yield* Effect.forEach(Arr.flatten(months), (params) => api.named.photos({ params }), {
      concurrency: MONTHS_AT_ONCE,
    });
    return { people, keys: Arr.flatten(keys) };
  });
  // A meal moved to a day already read, from one not read yet, is on neither. The second time finds it.
  const first = yield* readAll;
  const second = yield* readAll;
  const keys = HashSet.fromIterable([...first.keys, ...second.keys]);
  if (HashSet.isEmpty(keys)) {
    return yield* ListRefused.make({ message: 'No meal names a photo. No list was written.' });
  }

  yield* fs.writeFileString(
    options.file,
    Arr.join([DateTime.formatIso(readAt), ...Arr.sort(keys, Order.String), ''], '\n'),
  );
  yield* Console.log(`${HashSet.size(keys)} photos of ${second.people.length} people, in ${options.file}`);
}, Effect.scoped);

if (import.meta.main) {
  Command.make(
    'list-named-photos',
    {
      api: Flag.String('api').pipe(Flag.withDefault(PROD_API_URL), Flag.withDescription('Where the API answers')),
      file: Flag.String('file').pipe(Flag.withDescription('Where to write the list')),
    },
    list,
  ).pipe(
    Command.withDescription("Lists the photos that people's meals name."),
    Command.run({ version: '1.0.0' }),
    Effect.provide(BunServices.layer),
    BunRuntime.runMain,
  );
}
