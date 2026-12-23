import type { AnthropicClient } from '@effect/ai-anthropic';
import type { Caller } from '@gloups/domain/Ai/Caller';
import type { AiFailure } from '@gloups/domain/Ai/Failure';
import type { SpendLedger, SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import * as Stream from 'effect/Stream';
import { AiError, Chat, type LanguageModel, type Prompt } from 'effect/ai';

import { failureOf, failureOfEvent } from './failure.ts';
import { languageInstruction } from './language.ts';
import { metered } from './meter.ts';
import { type Effort, modelLayer, Models } from './models.ts';
import { type ModelTool, toolkitOf } from './tool-schema.ts';

/** Said on the last round, in the language of the prompts. */
const LAST_ROUND = "Réponds maintenant avec ce que tu sais, sans appeler d'outil.";

export interface Photo {
  readonly data: Uint8Array;
  readonly mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** What a call is made through: `providerLayer` gives the first two, and the server the ledger. */
export type Engine = AnthropicClient.AnthropicClient | Models | SpendLedger;

/** One call to the model, whatever it is for. */
export interface Call {
  readonly caller: Caller;
  readonly purpose: SpendPurpose;
  readonly effort: Effort;
  /** In French, and the same for everyone: the provider is asked to cache it. */
  readonly system: string;
  readonly text: string;
  /** Read by the model for photos, when there is one. */
  readonly image?: Photo | undefined;
  readonly tools?: readonly ModelTool[];
  /** How many times the model is asked at most: it may call tools each time. */
  readonly max: number;
  /** Asks for the answer on the last round, so the rounds do not end on a tool. */
  readonly mustAnswer: boolean;
}

export type Said =
  | { readonly _tag: 'Round' }
  | { readonly _tag: 'Text'; readonly delta: string }
  | { readonly _tag: 'Tool'; readonly name: string }
  /** The words of the round that called no tool, or none when every round called one. */
  | { readonly _tag: 'End'; readonly text: string; readonly model: string };

/**
 * The language goes after the cache's marker, in a block of its own: one
 * cached prefix, with the tools ahead of it, then serves both languages.
 */
function promptOf({ caller, image, system, text }: Call): Prompt.RawInput {
  const instruction = languageInstruction(caller.language);
  return [
    { role: 'system', content: system, options: { anthropic: { cacheControl: { type: 'ephemeral' } } } },
    ...(instruction === '' ? [] : [{ role: 'system' as const, content: instruction }]),
    {
      role: 'user',
      content: [...(image === undefined ? [] : [{ type: 'file' as const, ...image }]), { type: 'text', text }],
    },
  ];
}

const failed = (error: AiError.AiError | AiFailure): AiFailure =>
  AiError.isAiError(error) ? failureOf(error) : error;

/**
 * Asks the model until it answers without calling a tool, or has been asked
 * enough. Interrupting it closes the provider's connection.
 */
export const rounds = (call: Call): Stream.Stream<Said, AiFailure, Engine> =>
  Effect.gen(function* () {
    const models = yield* Models;
    const model = call.image === undefined ? models.words : models.photos;
    const toolkit = yield* toolkitOf(call.tools ?? []);
    const chat = yield* Chat.fromPrompt(promptOf(call));

    const round = (turn: number): Stream.Stream<Said, AiError.AiError | AiFailure, LanguageModel.LanguageModel> =>
      Stream.suspend(() => {
        let text = '';
        let called = false;
        // The tools stay offered: the provider drops them when told to use
        // none, and a history that holds tool calls needs them defined.
        const last = call.mustAnswer && turn > 1 && turn === call.max;
        return Stream.succeed<Said>({ _tag: 'Round' }).pipe(
          Stream.concat(
            chat.streamText({ prompt: last ? [{ role: 'user', content: LAST_ROUND }] : [], toolkit }).pipe(
              Stream.filterMapEffect((part) => {
                switch (part.type) {
                  case 'text-delta':
                    text += part.delta;
                    return Effect.succeed(Result.succeed<Said>({ _tag: 'Text', delta: part.delta }));
                  case 'tool-call':
                    called = true;
                    return Effect.succeed(Result.succeed<Said>({ _tag: 'Tool', name: part.name }));
                  case 'error':
                    return Effect.fail(failureOfEvent(part.error));
                  default:
                    return Effect.succeed(Result.failVoid);
                }
              }),
            ),
          ),
          Stream.concat(
            Stream.suspend(() =>
              called && turn < call.max ? round(turn + 1) : Stream.succeed<Said>({ _tag: 'End', text: called ? '' : text, model }),
            ),
          ),
        );
      });

    return round(1).pipe(
      Stream.mapError(failed),
      metered({ model, person: call.caller.person, purpose: call.purpose }),
      Stream.provide(modelLayer(model, call.effort)),
    );
  }).pipe(Stream.unwrap);
