import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { AccountDirectory } from '../src/AccountDirectory.external.ts';
import { CoachVoice } from '../src/Ai/CoachVoice.ts';
import { MacroWriter } from '../src/Ai/MacroWriter.ts';
import { MealReader } from '../src/Ai/MealReader.ts';
import { PlanWriter } from '../src/Ai/PlanWriter.ts';
import { TipWriter } from '../src/Ai/TipWriter.ts';
import { Catalogue } from '../src/Catalogue.external.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';

export const EmptyCatalogue = Catalogue.toLayer(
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

/** A model that never answers, over a catalogue with nothing in it. */
export const SilentModel = Layer.mergeAll(
  EmptyCatalogue,
  Layer.succeed(MealReader, {
    remembered: () => Effect.succeedNone,
    text: () => Effect.never,
    photo: () => Stream.never,
    foods: () => Effect.never,
    correction: () => Effect.never,
  }),
  Layer.succeed(PlanWriter, { ideas: () => Stream.never, week: () => Stream.never, batch: () => Stream.never }),
  Layer.succeed(CoachVoice, { answer: () => Stream.never }),
  Layer.succeed(TipWriter, { write: () => Effect.succeed([]) }),
  Layer.succeed(MacroWriter, { complete: () => Effect.succeedNone }),
);

/**
 * What the whole model asks of the world, where nobody ever answers: a plate
 * asked about stays being read. For the tests of any package that hosts it.
 */
export const Silence = Layer.mergeAll(
  SilentModel,
  PhotoStore.toLayer(
    Effect.succeed({
      read: () => Effect.succeed(new Uint8Array([1])),
      remove: () => Effect.void,
      removeAll: () => Effect.void,
    }),
  ),
  AccountDirectory.toLayer(
    Effect.succeed({
      email: () => Effect.succeed(null),
      signInWays: () => Effect.succeed([]),
      exists: () => Effect.succeed(true),
      remove: () => Effect.void,
    }),
  ),
);
