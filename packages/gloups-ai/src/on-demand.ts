import { CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import { MacroWriter } from '@gloups/domain/Ai/MacroWriter';
import { MealReader } from '@gloups/domain/Ai/MealReader';
import { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import { SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import { TipWriter } from '@gloups/domain/Ai/TipWriter';
import type * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import { HttpClient } from 'effect/http';

type Ports = CoachVoice | MacroWriter | MealReader | PlanWriter | TipWriter;
type Outside = EstimateCache | HttpClient.HttpClient | SpendLedger;

/** Every port of the model, whoever answers: a model (`aiLive`) or a script (`AiScripted`). */
export type AiLayer = Layer.Layer<Ports, Config.ConfigError, Outside>;

/**
 * The same ports, whose code is loaded by the call that needs it. The prompts,
 * the food table and the provider's client are a third of a Worker, which has
 * one second to start, and most requests ask nothing of a model.
 *
 * Each call builds what answers it, which is cheap: in a Worker, what one
 * request waits for cannot be shared with another.
 */
export const onDemand = (load: () => Promise<Layer.Layer<Ports, never, Outside>>) =>
  Layer.effectContext(
    Effect.gen(function* () {
      // Not the whole context: the span around this Layer would take every later call into its own trace.
      const outside = yield* Effect.context<Outside>().pipe(
        Effect.map(Context.pick(EstimateCache, HttpClient.HttpClient, SpendLedger)),
      );
      const ports = Effect.promise(load).pipe(Effect.flatMap(Layer.build), Effect.provideContext(outside));
      const ask = <Id extends Ports, Port, A, E>(key: Context.Key<Id, Port>, use: (port: Port) => Effect.Effect<A, E>) =>
        ports.pipe(
          Effect.flatMap((built) => use(Context.get(built, key))),
          Effect.scoped,
        );
      const listen = <Id extends Ports, Port, A, E, R>(
        key: Context.Key<Id, Port>,
        use: (port: Port) => Stream.Stream<A, E, R>,
      ) => Effect.map(ports, (built) => use(Context.get(built, key))).pipe(Stream.unwrap);

      return Context.empty().pipe(
        Context.add(CoachVoice, {
          answer: (request) => listen(CoachVoice, (voice) => voice.answer(request)),
        }),
        Context.add(MacroWriter, {
          complete: (product, missing) => ask(MacroWriter, (writer) => writer.complete(product, missing)),
        }),
        Context.add(MealReader, {
          remembered: (request) => ask(MealReader, (reader) => reader.remembered(request)),
          text: (request) => ask(MealReader, (reader) => reader.text(request)),
          photo: (request) => listen(MealReader, (reader) => reader.photo(request)),
          foods: (request) => ask(MealReader, (reader) => reader.foods(request)),
          correction: (request) => ask(MealReader, (reader) => reader.correction(request)),
        }),
        Context.add(PlanWriter, {
          ideas: (brief) => listen(PlanWriter, (writer) => writer.ideas(brief)),
          week: (brief) => listen(PlanWriter, (writer) => writer.week(brief)),
          batch: (brief) => listen(PlanWriter, (writer) => writer.batch(brief)),
        }),
        Context.add(TipWriter, {
          write: (brief) => ask(TipWriter, (writer) => writer.write(brief)),
        }),
      );
    }),
  );
