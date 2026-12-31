/** The coach, asking a scripted provider, with a journal that answers from a script and notes what it was asked. */
import { ActionRefused, CoachActions, type CoachMeal } from '@gloups/domain/Ai/CoachActions';
import { type CoachRequest, CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import type { DayPoint } from '@gloups/domain/rules/progress';
import { Array as Arr, Effect, Layer, Schema, Stream } from 'effect';

import { CoachVoiceLive } from '../../src/coach/voice.ts';
import { engine } from '../engine/engine.ts';
import { cases } from '../golden/cases.ts';
import type { ActionResult, CoachInput, GoldenCase } from '../golden/golden.ts';
import type { Reply } from '../provider-stub.ts';
import { requestOf } from './request.ts';

type CoachCase = Extract<GoldenCase, { readonly call: 'coach' }>;

export const coachCases = Arr.filter(cases, (golden): golden is CoachCase => golden.call === 'coach');

/** Someone with a journal, or someone who just came. */
export const inputOf = (name: 'coach-bare' | 'coach-gestures'): Effect.Effect<CoachInput> =>
  Arr.findFirst(coachCases, (golden) => golden.name === name).pipe(
    Effect.fromOption,
    Effect.map(({ input }) => input),
    Effect.orDie,
  );

/** One gesture or reading the coach asked for, in order. */
interface Asked {
  readonly action: string;
  readonly input: unknown;
  readonly callId?: string;
}

/** What the journal answers: what it could before the rebuild, or that a gesture is refused for a reason of today. */
export type JournalResult = ActionResult | { readonly refused: ActionRefused['reason'] };

/** Answers each gesture and each reading with the next result. */
export function journal(results: readonly JournalResult[]) {
  const asked: Asked[] = [];
  let next = 0;
  const answer = (one: Asked) =>
    Effect.suspend(() => {
      asked.push(one);
      const result = results[next];
      next += 1;
      return result === undefined ? Effect.die(`Nothing scripted for ${one.action}`) : Effect.succeed(result);
    });
  const act = ({ as, ...one }: Asked & { readonly as: CoachMeal['action'] }) =>
    Effect.flatMap(answer(one), (result) => {
      if ('meal' in result) return Effect.succeed({ ...result.meal, action: as });
      return 'refused' in result
        ? Effect.fail(ActionRefused.make({ reason: result.refused }))
        : Effect.die(`${one.action} was answered with a reading`);
    });

  const actions = CoachActions.of({
    logMeal: (input, callId) => act({ action: 'logMeal', as: 'logged', callId, input }),
    fixMeal: (input, callId) => act({ action: 'fixMeal', as: 'fixed', callId, input }),
    removeMeal: (input, callId) => act({ action: 'removeMeal', as: 'removed', callId, input }),
    setLever: (input, callId) =>
      Effect.sync(() => {
        asked.push({ action: 'setLever', callId, input });
        return { ...input, weekOf: '2026-11-16', target: Math.round(input.target) };
      }),
    readDays: (input) =>
      Effect.flatMap(answer({ action: 'readDays', input }), (result) =>
        // The days of a golden case are the domain's, written out.
        'days' in result ? Effect.succeed(result.days as unknown as readonly DayPoint[]) : Effect.die('No days'),
      ),
    readWeights: (input) =>
      Effect.flatMap(answer({ action: 'readWeights', input }), (result) =>
        'weighIns' in result
          ? Effect.succeed(Arr.map(result.weighIns, ({ kg, measuredAt }) => ({ at: measuredAt, kg })))
          : Effect.die('No weights'),
      ),
  });
  return { actions, asked };
}

/** What the last request says came of the tools called before it. */
const Told = Schema.fromJsonString(
  Schema.Struct({
    messages: Schema.Array(Schema.Struct({ content: Schema.Array(Schema.Struct({ content: Schema.optionalKey(Schema.String) })) })),
  }),
);
export const toldAfterTools = Effect.fnUntraced(function* (bodies: readonly string[]) {
  const { messages } = yield* Effect.orDie(Schema.decodeEffect(Told)(bodies.at(-1) ?? ''));
  return Arr.flatMap(messages, ({ content }) => Arr.flatMap(content, (one) => (one.content === undefined ? [] : [one.content])));
});

/** The events of one turn, and what it asked of the provider and of the journal. */
export const answered = Effect.fnUntraced(function* (input: {
  readonly replies: readonly Reply[];
  readonly results?: readonly JournalResult[];
  readonly request?: Partial<CoachRequest>;
}) {
  const { bodies, layer, spent } = yield* engine(input.replies);
  const { actions, asked } = journal(input.results ?? []);
  const request = yield* Effect.flatMap(inputOf('coach-bare'), requestOf);
  const events = yield* CoachVoice.pipe(
    Effect.flatMap((voice) => Stream.runCollect(voice.answer({ ...request, ...input.request }))),
    Effect.provide(Layer.provide(CoachVoiceLive, layer)),
    Effect.provideService(CoachActions, actions),
  );
  return { asked, bodies, events, spent };
});
