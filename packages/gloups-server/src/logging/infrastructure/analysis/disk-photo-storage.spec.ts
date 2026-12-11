import { beforeEach, describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, FileSystem, Layer, Path, PlatformError } from 'effect';
import { PhotoStorage } from '../../application/photo-storage';
import { PhotoMissing, PhotoStorageError } from '../../domain/photo';
import { photoStorageLayer } from './disk-photo-storage';

const diskFull = PlatformError.systemError({ _tag: 'Unknown', module: 'FileSystem', method: 'writeFile' });

let removed: { path: string; recursive: boolean | undefined }[];

const remove: FileSystem.FileSystem['remove'] = (path, options) =>
  Effect.sync(() => {
    removed.push({ path, recursive: options?.recursive });
  });

const run = <A, E>(
  disk: Partial<FileSystem.FileSystem>,
  use: (photos: PhotoStorage['Service']) => Effect.Effect<A, E>,
) =>
  Effect.service(PhotoStorage).pipe(
    Effect.flatMap(use),
    Effect.provide(
      photoStorageLayer('/photos').pipe(
        Layer.provide(Layer.merge(FileSystem.layerNoop({ remove, ...disk }), Path.layer)),
      ),
    ),
  );

beforeEach(() => {
  removed = [];
});

describe('the photo storage', () => {
  it('keeps a photo in its owner folder', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const written: string[] = [];
        const key = yield* run(
          {
            makeDirectory: (path, options) =>
              Effect.sync(() => {
                written.push(`mkdir ${path} ${options?.recursive}`);
              }),
            writeFile: (path) =>
              Effect.sync(() => {
                written.push(`write ${path}`);
              }),
          },
          (photos) => photos.save('user-1', new Uint8Array([1])),
        );

        expect(key).toMatch(/^user-1\/\d+-[\da-f]{12}\.jpg$/);
        expect(written).toEqual(['mkdir /photos/user-1 true', `write /photos/${key}`]);
      }),
    ));

  it('leaves nothing behind when a photo cannot be written', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failure = yield* run(
          { makeDirectory: () => Effect.void, writeFile: () => Effect.fail(diskFull) },
          (photos) => Effect.flip(photos.save('user-1', new Uint8Array([1]))),
        );

        expect(failure).toBeInstanceOf(PhotoStorageError);
        expect(failure.operation).toBe('save');
        expect(removed).toHaveLength(1);
        expect(removed[0]?.path).toStartWith('/photos/user-1/');
      }),
    ));

  it('says a read failed when a photo cannot be read', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failure = yield* run({}, (photos) => Effect.flip(photos.read('user-1/gone.jpg')));

        expect(failure).toBeInstanceOf(PhotoStorageError);
        expect(failure.operation).toBe('read');
      }),
    ));

  it('takes the smaller copies with a photo', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run({}, (photos) => photos.remove('user-1/a.jpg'));

        expect(Arr.map(removed, ({ path }) => path).sort()).toEqual([
          '/photos/user-1/a.jpg',
          '/photos/user-1/a.jpg.w160.jpg',
          '/photos/user-1/a.jpg.w480.jpg',
        ]);
      }),
    ));

  it('removes a person whole', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run({}, (photos) => photos.removeAll('user-1'));

        expect(removed).toEqual([{ path: '/photos/user-1', recursive: true }]);
      }),
    ));

  it('answers missing for a photo that is not there', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failure = yield* run({}, (photos) => Effect.flip(photos.open('user-1/gone.jpg')));

        expect(failure).toBeInstanceOf(PhotoMissing);
      }),
    ));

  it('hands back a smaller copy already made', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const source = yield* run({ exists: () => Effect.succeed(true) }, (photos) =>
          photos.open('user-1/a.jpg', '160'),
        );

        expect(source).toEqual({ _tag: 'File', path: '/photos/user-1/a.jpg.w160.jpg' });
      }),
    ));

  it('drops a smaller copy it could not finish', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failure = yield* run({}, (photos) => Effect.flip(photos.open('user-1/gone.jpg', '160')));

        expect(failure).toBeInstanceOf(PhotoMissing);
        expect(removed).toHaveLength(1);
        expect(removed[0]?.path).toMatch(/^\/photos\/user-1\/gone\.jpg\.w160\.jpg\.[\da-f]{8}\.part$/);
      }),
    ));
});
