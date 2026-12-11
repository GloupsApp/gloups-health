import { beforeEach, describe, expect, it } from 'bun:test';
import { Deferred, Effect, Fiber, FileSystem, Layer, Path, PlatformError } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestClock } from 'effect/testing';
import type { CatalogConfig } from '../../config';
import { Database } from '../../db/database';
import { CatalogImages } from '../application/catalog-images';
import { ImageNotFound } from '../domain/errors';
import { catalogImagesLayer } from './disk-catalog-images';

const config: CatalogConfig = {
  directory: '/catalog',
  lookupUserAgent: 'Lookups/1.0',
  imageUserAgent: 'Images/1.0',
};

const THUMBNAIL = 'https://images.openfoodfacts.org/images/products/303/front_fr.12.200.jpg';
const BARCODE = '3033710065967';
const BYTES = new Uint8Array([1, 2, 3]);

const database = {
  query: {
    catalogEntry: { findFirst: () => Effect.succeed({ imageUrl: THUMBNAIL }) },
    product: { findFirst: () => Effect.undefined },
  },
} as unknown as Database['Service'];

let asked: { url: string; userAgent: string | undefined }[];
let saved: string[];
let removed: string[];

const disk: Partial<FileSystem.FileSystem> = {
  makeDirectory: () => Effect.void,
  writeFile: (path) =>
    Effect.sync(() => {
      saved.push(`write ${path}`);
    }),
  rename: (from, to) =>
    Effect.sync(() => {
      saved.push(`move ${from} ${to}`);
    }),
  readFile: () => Effect.succeed(BYTES),
  remove: (path) =>
    Effect.sync(() => {
      removed.push(path);
    }),
};

function answering(respond: Effect.Effect<Response>) {
  return HttpClient.make((request, url) => {
    asked.push({ url: url.href, userAgent: request.headers['user-agent'] });
    return Effect.map(respond, (response) => HttpClientResponse.fromWeb(request, response));
  });
}

const found = Effect.sync(() => new Response(BYTES));

const run = <A, E>(
  client: HttpClient.HttpClient,
  use: (images: CatalogImages['Service']) => Effect.Effect<A, E>,
  fileSystem: Partial<FileSystem.FileSystem> = disk,
) =>
  CatalogImages.use(use).pipe(
    Effect.provide(
      Layer.merge(
        catalogImagesLayer(config).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(Database, database),
              Layer.succeed(HttpClient.HttpClient, client),
              FileSystem.layerNoop(fileSystem),
              Path.layer,
            ),
          ),
        ),
        TestClock.layer(),
      ),
    ),
  );

beforeEach(() => {
  asked = [];
  saved = [];
  removed = [];
});

describe('the catalogue images', () => {
  it('fetches from the fast host, as itself', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run(answering(found), (images) => images.open(BARCODE));

        expect(asked).toEqual([
          {
            url: 'https://static.openfoodfacts.org/images/products/303/front_fr.12.200.jpg',
            userAgent: 'Images/1.0',
          },
        ]);
      }),
    ));

  it('asks for the full cut of a shot when it is the one wanted', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run(answering(found), (images) => images.open(BARCODE, true));

        expect(asked[0]?.url).toEndWith('/front_fr.12.full.jpg');
      }),
    ));

  it('moves a download into place whole', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const source = yield* run(answering(found), (images) => images.open(BARCODE));

        const expected = `/catalog/images/${BARCODE}.jpg`;
        expect(source).toEqual({ _tag: 'File', path: expected });
        expect(saved).toEqual([`write ${expected}.part`, `move ${expected}.part ${expected}`]);
      }),
    ));

  it('asks no one for an image already kept', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const stored = { ...disk, exists: () => Effect.succeed(true) };

        yield* run(answering(found), (images) => images.open(BARCODE), stored);

        expect(asked).toEqual([]);
      }),
    ));

  it('leaves nothing behind when the move fails', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const stuck = PlatformError.systemError({ _tag: 'Unknown', module: 'FileSystem', method: 'rename' });
        const failing = { ...disk, rename: () => Effect.fail(stuck) };

        const failure = yield* run(
          answering(found),
          (images) => Effect.flip(images.open(BARCODE)),
          failing,
        );

        expect(failure).toBeInstanceOf(ImageNotFound);
        expect(removed).toEqual([`/catalog/images/${BARCODE}.jpg.part`]);
      }),
    ));

  it.each([
    ['refused', Effect.sync(() => new Response('', { status: 404 }))],
    ['empty', Effect.sync(() => new Response(new Uint8Array()))],
  ])('has no image when the answer is %s', (_, response) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const bytes = yield* run(answering(response), (images) => images.bytes(BARCODE));
        expect(bytes).toBeNull();
        expect(saved).toEqual([]);
      }),
    ));

  it('gives up on a download that never answers', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const seen = yield* run(answering(Effect.never), (images) =>
          Effect.gen(function* () {
            const reader = yield* Effect.forkChild(images.bytes(BARCODE));
            yield* TestClock.adjust('19 seconds');
            const early = reader.pollUnsafe();
            yield* TestClock.adjust('1 second');
            return { early, late: yield* Fiber.join(reader) };
          }),
        );

        expect(seen).toEqual({ early: undefined, late: null });
      }),
    ));

  it('downloads a barcode once, however many are waiting', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const answered = yield* Deferred.make<void>();

        const paths = yield* run(
          Deferred.await(answered).pipe(Effect.as(new Response(BYTES)), answering),
          (images) =>
            Effect.gen(function* () {
              const readers = yield* Effect.forkChild(
                Effect.all([images.open(BARCODE), images.open(BARCODE)], { concurrency: 'unbounded' }),
              );
              yield* Effect.yieldNow;
              yield* Deferred.succeed(answered, undefined);
              return yield* Fiber.join(readers);
            }),
        );

        const expected = { _tag: 'File' as const, path: `/catalog/images/${BARCODE}.jpg` };
        expect(paths).toEqual([expected, expected]);
        expect(asked).toHaveLength(1);
      }),
    ));

  it('finishes a download after the person who asked has left', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const answered = yield* Deferred.make<void>();
        const kept = yield* Deferred.make<void>();
        const keeping = {
          ...disk,
          rename: () => Deferred.succeed(kept, undefined).pipe(Effect.asVoid),
        };

        yield* run(
          Deferred.await(answered).pipe(Effect.as(new Response(BYTES)), answering),
          (images) =>
            Effect.gen(function* () {
              const reader = yield* Effect.forkChild(images.open(BARCODE));
              yield* Effect.yieldNow;
              yield* Fiber.interrupt(reader);
              yield* Deferred.succeed(answered, undefined);
              yield* Deferred.await(kept);
            }),
          keeping,
        );

        expect(saved).toEqual([`write /catalog/images/${BARCODE}.jpg.part`]);
      }),
    ));
});

