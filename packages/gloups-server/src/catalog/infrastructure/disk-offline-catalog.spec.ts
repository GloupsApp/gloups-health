import { describe, expect, it } from 'bun:test';
import { Effect, FileSystem, Layer, Path, Schema } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { offlineCatalogLayer } from './disk-offline-catalog';

const run = <A, E>(
  disk: Partial<FileSystem.FileSystem>,
  use: (catalog: OfflineCatalog['Service']) => Effect.Effect<A, E>,
) =>
  OfflineCatalog.use(use).pipe(
    Effect.provide(
      offlineCatalogLayer('/catalog').pipe(Layer.provide(Layer.merge(FileSystem.layerNoop(disk), Path.layer))),
    ),
  );

const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const manifest = { version: '2026-11-05', products: 2, bytes: 10, country: 'fr' };

function holding(text: string, read: string[] = []) {
  return {
    readFileString: (path: string) => {
      read.push(path);
      return Effect.succeed(text);
    },
  };
}

describe('the offline catalogue', () => {
  it('reads a manifest with no delta as having none', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const text = yield* toJson(manifest);
        const read = yield* run(holding(text), (catalog) => catalog.manifest('fr'));

        expect(read).toEqual({ ...manifest, delta: null });
      }),
    ));

  it('keeps the delta a manifest names', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const delta = { from: '2026-11-04', bytes: 4 };

        const text = yield* toJson({ ...manifest, delta });
        const read = yield* run(holding(text), (catalog) => catalog.manifest('fr'));

        expect(read.delta).toEqual(delta);
      }),
    ));

  it.each([
    ['not JSON', Effect.succeed('not json')],
    ['the wrong shape', toJson({ version: 1 })],
  ])('treats a manifest that is %s as missing', (_, written) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const text = yield* written;
        const failure = yield* run(holding(text), (catalog) => Effect.flip(catalog.manifest('fr')));

        expect(failure.file).toBe('catalog');
      }),
    ));

  it('treats an unreadable manifest as missing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const failure = yield* run({}, (catalog) => Effect.flip(catalog.manifest('fr')));

        expect(failure.file).toBe('catalog');
      }),
    ));

  it('names which file was not built', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const [catalogue, delta] = yield* run({}, (catalog) =>
          Effect.all([Effect.flip(catalog.openCatalog('fr')), Effect.flip(catalog.openDelta('fr'))], {
            concurrency: 1,
          }),
        );

        expect([catalogue.file, delta.file]).toEqual(['catalog', 'delta']);
      }),
    ));

  it('finds the files the build wrote', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const stat = () => Effect.succeed({} as FileSystem.File.Info);

        const sources = yield* run({ stat }, (catalog) =>
          Effect.all([catalog.openCatalog('fr'), catalog.openDelta('fr')], { concurrency: 1 }),
        );

        expect(sources).toEqual([
          { _tag: 'File', path: '/catalog/catalog-fr.sqlite.gz' },
          { _tag: 'File', path: '/catalog/catalog-fr.delta.json.gz' },
        ]);
      }),
    ));

  it('reads each country from its own files, France under the names it always had', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const read: string[] = [];
        const stat = () => Effect.succeed({} as FileSystem.File.Info);
        const text = yield* toJson({ ...manifest, country: 'us' });

        const sources = yield* run({ ...holding(text, read), stat }, (catalog) =>
          Effect.all(
            [catalog.manifest('us'), catalog.manifest('fr'), catalog.openCatalog('us'), catalog.openDelta('us')],
            { concurrency: 1 },
          ),
        );

        expect(read).toEqual(['/catalog/catalog-us.json', '/catalog/catalog-fr.json']);
        expect(sources.slice(2)).toEqual([
          { _tag: 'File', path: '/catalog/catalog-us.sqlite.gz' },
          { _tag: 'File', path: '/catalog/catalog-us.delta.json.gz' },
        ]);
      }),
    ));
});
