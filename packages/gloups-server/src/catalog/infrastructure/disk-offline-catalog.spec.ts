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

function holding(text: string) {
  return { readFileString: () => Effect.succeed(text) };
}

describe('the offline catalogue', () => {
  it('reads a manifest with no delta as having none', async () => {
    const read = await run(holding(JSON.stringify(manifest)), (catalog) => catalog.manifest);

    expect(read).toEqual({ ...manifest, delta: null });
  });

  it('keeps the delta a manifest names', async () => {
    const delta = { from: '2026-11-04', bytes: 4 };

    const read = await run(holding(JSON.stringify({ ...manifest, delta })), (catalog) => catalog.manifest);

    expect(read.delta).toEqual(delta);
  });

  it.each([
    ['not JSON', 'not json'],
    ['the wrong shape', JSON.stringify({ version: 1 })],
  ])('treats a manifest that is %s as missing', async (_, text) => {
    const failure = await run(holding(text), (catalog) => Effect.flip(catalog.manifest));

    expect(failure.file).toBe('catalog');
  });

  it('treats an unreadable manifest as missing', async () => {
    const failure = await run({}, (catalog) => Effect.flip(catalog.manifest));

    expect(failure.file).toBe('catalog');
  });

  it('names which file was not built', async () => {
    const [catalogue, delta] = await run({}, (catalog) =>
      Effect.all([Effect.flip(catalog.catalogPath), Effect.flip(catalog.deltaPath)]),
    );

    expect([catalogue.file, delta.file]).toEqual(['catalog', 'delta']);
  });

  it('finds the files the build wrote', async () => {
    const stat = () => Effect.succeed({} as FileSystem.File.Info);

    const paths = await run({ stat }, (catalog) => Effect.all([catalog.catalogPath, catalog.deltaPath]));

    expect(paths).toEqual(['/catalog/catalog-fr.sqlite.gz', '/catalog/catalog-fr.delta.json.gz']);
  });
});
