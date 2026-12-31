import { expect, it } from '@effect/vitest';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';

import { AccountDirectory } from '../src/AccountDirectory.external.ts';
import { Catalogue, CatalogueUnavailable } from '../src/Catalogue.external.ts';
import { PersonId } from '../src/Person.id.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import type { Product, StoredProduct } from '../src/rules/product.ts';

const sam = PersonId.make('sam');
const skyr: Product = {
  barcode: '3000000000001',
  name: 'Skyr nature',
  nameEn: 'Plain skyr',
  brand: null,
  kcalPer100: 64,
  proteinPer100: 11,
  carbPer100: 4,
  fatPer100: 0.2,
  fiberPer100: 0,
  alcoholPer100: 0,
  sugarsPer100: 4,
  satFatPer100: null,
  saltPer100: null,
  nutriscoreGrade: 'a',
  nutriscorePoints: null,
  novaGroup: 1,
  additives: [],
  organic: false,
  allergens: ['milk'],
  ingredients: null,
  categories: ['skyrs'],
  beverage: false,
  servingG: null,
  packageG: 450,
  imageUrl: null,
};

/** What the host gives a call: these adapters read nothing from it. */
const host = Effect.provideService(RuntimeContext, {
  Type: 'Test',
  id: 'test',
  env: {},
  get: () => Effect.die('unused'),
  set: () => Effect.die('unused'),
});

it.effect('keeps both names of a product, and says when the source is away', () => {
  let kept: StoredProduct | null = null;
  const memory = Catalogue.toLayer(
    Effect.succeed({
      product: () => Effect.sync(() => kept),
      fetchProduct: ({ barcode }) => (barcode === skyr.barcode ? Effect.succeed(skyr) : CatalogueUnavailable.make()),
      saveProduct: (one) =>
        Effect.sync(() => {
          kept = one;
        }),
      entry: () => Effect.succeed(null),
      search: () => Effect.succeed([]),
      alternatives: () => CatalogueUnavailable.make(),
      additives: ({ codes }) => Effect.succeed({ known: [], unread: codes }),
      manifest: () => Effect.succeed(null),
    }),
  );
  return Effect.gen(function* () {
    const catalogue = yield* Catalogue;
    const product = yield* catalogue.fetchProduct({ barcode: skyr.barcode });
    if (product === null) return yield* Effect.die('the source has it');
    yield* catalogue.saveProduct({ product, version: 6, fetchedAt: 1, macrosFilled: false });

    const stored = yield* catalogue.product({ barcode: skyr.barcode });
    expect(stored?.product).toMatchObject({ name: 'Skyr nature', nameEn: 'Plain skyr' });
    const away = yield* catalogue.fetchProduct({ barcode: '0' }).pipe(Effect.flip);
    expect(away).toEqual(CatalogueUnavailable.make());
  }).pipe(host, Effect.provide(memory));
});

it.effect("moves a photo's bytes, and answers none for one that is gone", () => {
  const photos = new Map([['sam/meal-1/0.jpg', new Uint8Array([255, 216])]]);
  const memory = PhotoStore.toLayer(
    Effect.succeed({
      read: ({ key }) => Effect.sync(() => photos.get(key) ?? null),
      remove: ({ keys }) =>
        Effect.sync(() => {
          for (const key of keys) photos.delete(key);
        }),
      removeAll: () => Effect.sync(() => photos.clear()),
    }),
  );
  return Effect.gen(function* () {
    const store = yield* PhotoStore;
    const key = 'sam/meal-1/0.jpg';
    const before = yield* store.read({ key });
    expect(before).toEqual(new Uint8Array([255, 216]));
    yield* store.remove({ keys: [key] });
    yield* store.remove({ keys: [key] });
    const after = yield* store.read({ key });
    expect(after).toBeNull();
    yield* store.removeAll({ person: sam });
  }).pipe(host, Effect.provide(memory));
});

it.effect('refuses an adapter that answers what the directory never says', () => {
  const broken = AccountDirectory.toLayer(
    Effect.succeed({
      email: () => Effect.succeed(null),
      signInWays: () => Effect.succeed(['credential']),
      exists: () => Effect.succeed('yes' as unknown as boolean),
      remove: () => Effect.void,
    }),
  );
  return Effect.gen(function* () {
    const directory = yield* AccountDirectory;
    const ways = yield* directory.signInWays({ person: sam });
    expect(ways).toEqual(['credential']);
    const exists = yield* directory.exists({ person: sam }).pipe(Effect.exit);
    expect(Exit.hasDies(exists)).toBe(true);
  }).pipe(host, Effect.provide(Layer.orDie(broken)));
});
