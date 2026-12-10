import { describe, expect, it } from 'bun:test';
import { Effect, FileSystem, Layer, Path } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { offlineCatalogLayer } from './disk-offline-catalog';

const run = <A, E>(
  disk: Partial<FileSystem.FileSystem>,
  use: (catalog: OfflineCatalog['Service']) => Effect.Effect<A, E>,
) =>
  Effect.runPromise(
    Effect.flatMap(Effect.service(OfflineCatalog), use).pipe(
      Effect.provide(
        offlineCatalogLayer('/catalog').pipe(Layer.provide(Layer.merge(FileSystem.layerNoop(disk), Path.layer))),
      ),
    ),
  );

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
  it('reads a manifest with no delta as having none', async () => {
    const read = await run(holding(JSON.stringify(manifest)), (catalog) => catalog.manifest('fr'));

    expect(read).toEqual({ ...manifest, delta: null });
  });

  it('keeps the delta a manifest names', async () => {
    const delta = { from: '2026-11-04', bytes: 4 };

    const read = await run(holding(JSON.stringify({ ...manifest, delta })), (catalog) => catalog.manifest('fr'));

    expect(read.delta).toEqual(delta);
  });

  it.each([
    ['not JSON', 'not json'],
    ['the wrong shape', JSON.stringify({ version: 1 })],
  ])('treats a manifest that is %s as missing', async (_, text) => {
    const failure = await run(holding(text), (catalog) => Effect.flip(catalog.manifest('fr')));

    expect(failure.file).toBe('catalog');
  });

  it('treats an unreadable manifest as missing', async () => {
    const failure = await run({}, (catalog) => Effect.flip(catalog.manifest('fr')));

    expect(failure.file).toBe('catalog');
  });

  it('names which file was not built', async () => {
    const [catalogue, delta] = await run({}, (catalog) =>
      Effect.all([Effect.flip(catalog.openCatalog('fr')), Effect.flip(catalog.openDelta('fr'))]),
    );

    expect([catalogue.file, delta.file]).toEqual(['catalog', 'delta']);
  });

  it('finds the files the build wrote', async () => {
    const stat = () => Effect.succeed({} as FileSystem.File.Info);

    const sources = await run({ stat }, (catalog) => Effect.all([catalog.openCatalog('fr'), catalog.openDelta('fr')]));

    expect(sources).toEqual([
      { _tag: 'File', path: '/catalog/catalog-fr.sqlite.gz' },
      { _tag: 'File', path: '/catalog/catalog-fr.delta.json.gz' },
    ]);
  });

  it('reads each country from its own files, France under the names it always had', async () => {
    const read: string[] = [];
    const stat = () => Effect.succeed({} as FileSystem.File.Info);
    const text = JSON.stringify({ ...manifest, country: 'us' });

    const sources = await run({ ...holding(text, read), stat }, (catalog) =>
      Effect.all([catalog.manifest('us'), catalog.manifest('fr'), catalog.openCatalog('us'), catalog.openDelta('us')]),
    );

    expect(read).toEqual(['/catalog/catalog-us.json', '/catalog/catalog-fr.json']);
    expect(sources.slice(2)).toEqual([
      { _tag: 'File', path: '/catalog/catalog-us.sqlite.gz' },
      { _tag: 'File', path: '/catalog/catalog-us.delta.json.gz' },
    ]);
  });
});
