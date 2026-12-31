import type { AiFailure } from '@gloups/domain/Ai/Failure';
import { CoachActions } from '@gloups/domain/Ai/CoachActions';
import { type CoachEvent, type CoachRequest, CoachTool, CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Sink from 'effect/Sink';
import * as Stream from 'effect/Stream';

import { capturedEngine } from '../engine/capture.ts';
import { type Engine, rounds, type Said } from '../engine/rounds.ts';
import { COACH_SYSTEM_PROMPT, coachMessage } from './prompt.ts';
import { replyOf } from './reply.ts';
import { coachTools, type Made, nothingMade } from './tools.ts';

/** Room for a few meals noted one after the other, then the answer. */
const MAX_ROUNDS = 6;

const isTool = Schema.is(CoachTool);

/** Tells one turn as the screen follows it, from what the model says and does. */
function teller({ language, made }: { readonly language: CoachRequest['language']; readonly made: Made }) {
  let spoken = false;
  /** What was said on the way to a tool is not the answer. */
  const withdrawn = (): readonly CoachEvent[] => {
    if (!spoken) return [];
    spoken = false;
    return [{ _tag: 'Restarted' }];
  };

  return (said: Said): readonly CoachEvent[] => {
    switch (said._tag) {
      case 'Round':
        return withdrawn();
      case 'Text':
        spoken = true;
        return [{ _tag: 'Wrote', text: said.delta }];
      case 'Tool':
        return [...withdrawn(), ...(isTool(said.name) ? [{ _tag: 'Working' as const, tool: said.name }] : [])];
      case 'End': {
        const { lever, meals, plate } = made;
        const text = replyOf({ words: said.text, meals, showedPlate: plate !== null, language });
        return [{ _tag: 'Answered', text, meals, lever, plate }];
      }
    }
  };
}

/**
 * Joins the words written within 200 ms: each event of a turn is stored, and a
 * watcher needs no more than five a second. Anything else goes out at once,
 * after the words said before it.
 */
export const joinWords = <E, R>(events: Stream.Stream<CoachEvent, E, R>): Stream.Stream<CoachEvent, E, R> =>
  events.pipe(
    Stream.aggregateWithin(
      Sink.takeUntil((event: CoachEvent) => event._tag !== 'Wrote'),
      Schedule.spaced('200 millis'),
    ),
    Stream.map((group): readonly CoachEvent[] => {
      const text = Arr.join(
        Arr.map(group, (event) => (event._tag === 'Wrote' ? event.text : '')),
        '',
      );
      const words: readonly CoachEvent[] = text === '' ? [] : [{ _tag: 'Wrote', text }];
      return [...words, ...Arr.filter(group, (event) => event._tag !== 'Wrote')];
    }),
    Stream.flattenIterable,
  );

const answering = (request: CoachRequest): Stream.Stream<CoachEvent, AiFailure, CoachActions | Engine> =>
  Effect.gen(function* () {
    const { language } = request;
    const actions = yield* CoachActions;
    const made = nothingMade();
    return rounds({
      caller: request,
      effort: 'medium',
      max: MAX_ROUNDS,
      // Out of rounds, the turn says what it did.
      mustAnswer: false,
      purpose: 'coach',
      system: COACH_SYSTEM_PROMPT,
      text: coachMessage(request),
      tools: coachTools({ actions, language, made }),
    }).pipe(Stream.map(teller({ language, made })), Stream.flattenIterable, joinWords);
  }).pipe(Stream.unwrap);

/** The coach, answering with the model. What it does to the journal is the domain's, behind `CoachActions`. */
export const CoachVoiceLive = Layer.effect(
  CoachVoice,
  capturedEngine.pipe(
    Effect.map((engine) => ({ answer: (request: CoachRequest) => Stream.provideContext(answering(request), engine) })),
  ),
);
