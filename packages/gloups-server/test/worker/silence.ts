import { CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import { MacroWriter } from '@gloups/domain/Ai/MacroWriter';
import { MealReader } from '@gloups/domain/Ai/MealReader';
import { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import { TipWriter } from '@gloups/domain/Ai/TipWriter';
import { Catalogue } from '@gloups/domain/Catalogue.external';
import { Effect, Layer, Stream } from 'effect';

/** A model that never answers and a catalogue with nothing in it, for a Worker whose test is about neither. */
export const Silence = Layer.mergeAll(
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
  Catalogue.toLayer(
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
  ),
);
