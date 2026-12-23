import * as Cloudflare from '@alchemy.run/cloudflare';
import { Credentials } from '@distilled.cloud/cloudflare/Credentials';
import {
  Array as Arr,
  Clock,
  Config,
  Console,
  DateTime,
  Duration,
  Effect,
  FileSystem,
  HashSet,
  Option,
  Order,
  pipe,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
} from 'effect';
import { Command, Flag } from 'effect/cli';
import type { HttpClient } from 'effect/http';
import { originalKey } from './photo-key.ts';

/** The app drops an entry after a week of waiting. Until then, a photo can still be named. */
const MAY_STILL_WAIT = Duration.days(8);

/** The most R2 deletes in one call. */
const DELETE_MAX = 1000;

class ListRefused extends Schema.TaggedError<ListRefused, { readonly brand: unique symbol }>()('ListRefused', {
  message: Schema.String,
}) {}

/** As `Date.toISOString` writes it. A day alone would be hours off. */
const ReadAt = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)).pipe(
  Schema.decodeTo(Schema.DateTimeUtcFromString),
);

type Stored = Pick<Cloudflare.R2.R2Object, 'key' | 'size' | 'uploaded'>;

/** Of each photo no meal names: the photo, its smaller copies, and nothing sent after `before`. */
const orphans = (stored: ReadonlyArray<Stored>, named: HashSet.HashSet<string>, before: number) =>
  pipe(
    Arr.groupBy(stored, (object) => originalKey(object.key)),
    Rec.filter(
      (objects, key) =>
        !HashSet.has(named, key) &&
        // A copy is made whenever someone looks, so the photo's own date counts, if it is there. No date, it stays.
        pipe(
          Arr.findFirst(objects, (object) => object.key === key),
          Option.match({ onNone: () => objects, onSome: (photo) => [photo] }),
          Arr.every((object) => object.uploaded !== undefined && object.uploaded.getTime() < before),
        ),
    ),
    Rec.toEntries,
    Arr.sortWith(([key]) => key, Order.String),
  );

/** The bucket, over Cloudflare's API and with the owner's own access to it. */
const bucketNamed = Effect.fnUntraced(function* (name: string) {
  const access = yield* Effect.context<Credentials | HttpClient.HttpClient>();
  const accountId = yield* Config.NonEmptyString('CLOUDFLARE_ACCOUNT_ID');
  return Cloudflare.R2.makeReadWriteR2HttpClient(
    { authorize: Effect.provideContext(access), accountId: Effect.succeed(accountId) },
    Effect.succeed(name),
    Effect.succeed('eu'),
  );
});

const purge = Effect.fn('purge')(function* (options: {
  readonly bucket: string;
  readonly named: string;
  readonly apply: boolean;
}) {
  const fs = yield* FileSystem.FileSystem;
  const now = yield* Clock.currentTimeMillis;
  const text = yield* fs.readFileString(options.named);
  const [firstLine, ...keys] = pipe(text, Str.split('\n'), Arr.map(Str.trim));
  // A photo sent since the meals were read may be named by one the list does not know. The file's
  // own date does not tell: copying the file renews it.
  const readAt = yield* Schema.decodeEffect(ReadAt)(firstLine).pipe(
    Effect.map(DateTime.toEpochMillis),
    Effect.filterOrFail((at) => at <= now),
    Effect.mapError(() =>
      ListRefused.make({ message: `${options.named} must start with when the meals were read, as 2026-01-31T12:00:00.000Z.` }),
    ),
  );
  const named = pipe(keys, Arr.filter(Str.isNonEmpty), HashSet.fromIterable);
  if (HashSet.isEmpty(named)) {
    return yield* ListRefused.make({ message: `${options.named} names no photo: every photo would be deleted.` });
  }
  const before = readAt - Duration.toMillis(MAY_STILL_WAIT);

  const bucket = yield* bucketNamed(options.bucket);
  const stored = yield* Stream.paginate(undefined as string | undefined, (cursor) =>
    Effect.map(
      bucket.list(cursor === undefined ? {} : { cursor }),
      (page) => [page.objects, page.truncated ? Option.some(page.cursor) : Option.none()] as const,
    ),
  ).pipe(Stream.runCollect);

  const found = orphans(stored, named, before);
  for (const [key, objects] of found) {
    const size = Arr.reduce(objects, 0, (sum, object) => sum + object.size);
    yield* Console.log(`${key}: no meal, ${objects.length} files, ${size} bytes`);
  }
  if (options.apply) {
    const keys = Arr.flatMap(found, ([, objects]) => Arr.map(objects, (object) => object.key));
    yield* Effect.forEach(Arr.chunksOf(keys, DELETE_MAX), (chunk) => bucket.delete(chunk), {
      concurrency: 1,
      discard: true,
    });
  }
  const limit = DateTime.formatIso(DateTime.makeUnsafe(before));
  yield* Console.log(
    `${stored.length} files, ${HashSet.size(named)} photos named by meals. ` +
      `${found.length} photos sent before ${limit} are named by none: ` +
      (options.apply ? 'deleted.' : 'run again with --apply to delete them.'),
  );
});

/** Finds the photos no meal names, says which, and deletes them when told to. */
export const purgeCommand = Command.make(
  'purge-orphan-photos',
  {
    bucket: Flag.String('bucket').pipe(Flag.withDescription('The bucket, by its name at Cloudflare')),
    named: Flag.File('named', { mustExist: true }).pipe(
      Flag.withDescription('When the meals were read, on a line of its own, then every photo key they name, one a line'),
    ),
    apply: Flag.Boolean('apply').pipe(Flag.withDefault(false), Flag.withDescription('Delete them')),
  },
  purge,
).pipe(Command.withDescription('Reports the photos no meal names. Deletes them only with --apply.'));
