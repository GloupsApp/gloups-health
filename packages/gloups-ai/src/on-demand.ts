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
import type * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';
import { HttpClient } from 'effect/http';

import type { Models } from './engine/models.ts';

type Ports = CoachVoice | MacroWriter | MealReader | PlanWriter | TipWriter;
type Outside = EstimateCache | HttpClient.HttpClient | SpendLedger;

/** Every port of the model, whoever answers: a model (`aiLive`) or a script (`AiScripted`). */
export type AiLayer = Layer.Layer<Ports, Config.ConfigError, Outside>;

/**
 * The same ports, whose code is loaded by the call that needs it: a Worker has
 * one second to start, and most requests ask nothing of a model. Each brings
 * its own and no more: the tips and the macros are written inside a request,
 * which has 10 ms on the free plan and no need of the food table.
 *
 * Each call builds what answers it, which is cheap: in a Worker, what one
 * request waits for cannot be shared with another.
 */
export const onDemand = (models: () => Promise<Layer.Layer<Models, never, Outside>>) =>
  Layer.effectContext(
    Effect.gen(function* () {
      // Not the whole context: the span around this Layer would take every later call into its own trace.
      const outside = yield* Effect.context<Outside>().pipe(
        Effect.map(Context.pick(EstimateCache, HttpClient.HttpClient, SpendLedger)),
      );
      const load = <Id extends Ports, Port>(
        key: Context.Key<Id, Port>,
        live: () => Promise<Layer.Layer<Id, never, Models | Outside>>,
      ) =>
        Effect.promise(() => Promise.all([live(), models()])).pipe(
          Effect.flatMap(([port, answering]) => port.pipe(Layer.provide(answering), Layer.build)),
          Effect.map((built) => Context.get(built, key)),
          Effect.provideContext(outside),
        );
      const coach = load(CoachVoice, () => import('./coach/voice.ts').then(({ CoachVoiceLive }) => CoachVoiceLive));
      const macros = load(MacroWriter, () => import('./macros/writer.ts').then(({ MacroWriterLive }) => MacroWriterLive));
      const meals = load(MealReader, () => import('./meals/reader.ts').then(({ MealReaderLive }) => MealReaderLive));
      const plans = load(PlanWriter, () => import('./plans/writer.ts').then(({ PlanWriterLive }) => PlanWriterLive));
      const tips = load(TipWriter, () => import('./tips/writer.ts').then(({ TipWriterLive }) => TipWriterLive));

      const ask = <Port, A, E>(
        port: Effect.Effect<Port, never, Scope.Scope>,
        use: (port: Port) => Effect.Effect<A, E>,
      ) => port.pipe(Effect.flatMap(use), Effect.scoped);
      const listen = <Port, A, E, R>(
        port: Effect.Effect<Port, never, Scope.Scope>,
        use: (port: Port) => Stream.Stream<A, E, R>,
      ) => port.pipe(Effect.map(use), Stream.unwrap);

      return Context.empty().pipe(
        Context.add(CoachVoice, {
          answer: (request) => listen(coach, (voice) => voice.answer(request)),
        }),
        Context.add(MacroWriter, {
          complete: (product, missing) => ask(macros, (writer) => writer.complete(product, missing)),
        }),
        Context.add(MealReader, {
          remembered: (request) => ask(meals, (reader) => reader.remembered(request)),
          text: (request) => ask(meals, (reader) => reader.text(request)),
          photo: (request) => listen(meals, (reader) => reader.photo(request)),
          foods: (request) => ask(meals, (reader) => reader.foods(request)),
          correction: (request) => ask(meals, (reader) => reader.correction(request)),
        }),
        Context.add(PlanWriter, {
          ideas: (brief) => listen(plans, (writer) => writer.ideas(brief)),
          week: (brief) => listen(plans, (writer) => writer.week(brief)),
          batch: (brief) => listen(plans, (writer) => writer.batch(brief)),
        }),
        Context.add(TipWriter, {
          write: (brief) => ask(tips, (writer) => writer.write(brief)),
        }),
      );
    }),
  );
