import { Story } from '@alchemy.run/domain/Story';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { AccountDirectory } from '../src/AccountDirectory.external.ts';
import { MacroWriter } from '../src/Ai/MacroWriter.ts';
import { TipWriter } from '../src/Ai/TipWriter.ts';
import { Catalogue } from '../src/Catalogue.external.ts';
import { Gloups, GloupsHandlers } from '../src/Gloups.model.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { type Script, scripted } from './Coach.fixtures.ts';
import { writer } from './Kitchen.fixtures.ts';

/** The model of the whole of Gloups, as scripted. What a test does not script must not be asked. */
export const model = (script: Script = {}) =>
  Layer.mergeAll(
    scripted(script),
    writer(),
    Layer.succeed(TipWriter, { write: () => Effect.die('nobody was to write a tip') }),
    Layer.succeed(MacroWriter, { complete: () => Effect.die('nobody was to read a label') }),
  );

/** A model that never says a word. */
export const silence: Script = {
  voice: () => Stream.never,
  reader: { text: () => Effect.never, photo: () => Stream.never, foods: () => Effect.never, correction: () => Effect.never },
};

/** Everything Gloups is, with the outside systems for a story to answer. */
export const gloups = (script?: Script) =>
  Story.make(Gloups, {
    layer: GloupsHandlers.pipe(Layer.provide(model(script))),
    stub: [AccountDirectory, Catalogue, PhotoStore],
  });

const EmptyCatalogue = Catalogue.toLayer(
  Effect.succeed({
    product: () => Effect.succeed(null),
    fetchProduct: () => Effect.succeed(null),
    saveProduct: () => Effect.void,
    entry: () => Effect.succeed(null),
    search: () => Effect.succeed([]),
    alternatives: () => Effect.succeed([]),
    additives: ({ codes }) => Effect.succeed({ known: [], unread: codes }),
    manifest: () => Effect.succeed(null),
  }),
);

/** The outside systems in memory: the photos there are, and the accounts that went. */
export function outside() {
  const photos = new Set<string>();
  const gone = new Set<string>();
  const layer = Layer.mergeAll(
    EmptyCatalogue,
    AccountDirectory.toLayer(
      Effect.succeed({
        email: ({ person }) => Effect.sync(() => (gone.has(person) ? null : `${person}@example.test`)),
        signInWays: () => Effect.succeed(['credential', 'apple']),
        exists: ({ person }) => Effect.sync(() => !gone.has(person)),
        remove: ({ person }) => Effect.sync(() => void gone.add(person)),
      }),
    ),
    PhotoStore.toLayer(
      Effect.succeed({
        read: ({ key }) => Effect.sync(() => (photos.has(key) ? new Uint8Array([1]) : null)),
        remove: ({ keys }) =>
          Effect.sync(() => {
            for (const key of keys) photos.delete(key);
          }),
        removeAll: ({ person }) =>
          Effect.sync(() => {
            for (const key of photos) if (Str.startsWith(key, `${person}/`)) photos.delete(key);
          }),
      }),
    ),
  );
  return { photos, gone, layer };
}
