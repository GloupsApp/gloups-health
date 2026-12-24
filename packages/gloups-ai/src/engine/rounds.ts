import type { Caller } from '@gloups/domain/Ai/Caller';
import { AiFailure } from '@gloups/domain/Ai/Failure';
import type { SpendLedger, SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import { AiError, Chat, type LanguageModel, type Prompt } from 'effect/ai';

import { failureOf, failureOfEvent } from './failure.ts';
import { languageInstruction } from './language.ts';
import { metered } from './meter.ts';
import { type Effort, Models } from './models.ts';
import { type Called, type ModelTool, resultOf, toolkitOf, toolRunner } from './tool-schema.ts';

/** Said on the last round, in the language of the prompts. */
const LAST_ROUND = "Réponds maintenant avec ce que tu sais, sans appeler d'outil.";

interface Photo {
  readonly data: Uint8Array;
  readonly mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** What a call is made through: the provider's Layer gives the first, and the server the ledger. */
export type Engine = Models | SpendLedger;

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

/** What the provider calls an answer it finished. With any other word, what it called for may be half said. */
const isWhole = Schema.is(Schema.Literals(['stop', 'tool-calls', 'pause']));

/** Told in place of what a tool answers, when nothing was run. */
const CUT = "Erreur: ta réponse a été coupée, rien n'a été fait.";

/**
 * Asks the model until it answers without calling a tool, or has been asked
 * enough. Interrupting it closes the provider's connection.
 */
export const rounds = (call: Call): Stream.Stream<Said, AiFailure, Engine> =>
  Effect.gen(function* () {
    const { layer, photos, provider, words } = yield* Models;
    const model = call.image === undefined ? words : photos;
    const { effort, max, mustAnswer, purpose, tools = [] } = call;
    const toolkit = toolkitOf(tools);
    const run = toolRunner(tools);
    const chat = yield* Chat.fromPrompt(promptOf(call));

    /** `results` are what the tools of the round before said. */
    const round = (
      turn: number,
      ...results: readonly Prompt.MessageEncoded[]
    ): Stream.Stream<Said, AiError.AiError | AiFailure, LanguageModel.LanguageModel> =>
      Stream.suspend(() => {
        let text = '';
        let whole = false;
        const called: Called[] = [];
        // The tools stay offered: the provider drops them when told to use
        // none, and a history that holds tool calls needs them defined.
        const last = mustAnswer && turn > 1 && turn === max;
        const prompt: Prompt.RawInput = last ? [...results, { role: 'user', content: LAST_ROUND }] : results;

        // Out of rounds, they are still run: what the coach does to the journal is wanted all the same.
        const next = Effect.gen(function* () {
          if (called.length === 0) return Stream.succeed<Said>({ _tag: 'End', text, model });
          const content = yield* Effect.forEach(called, (one) => (whole ? run(one) : Effect.succeed(resultOf(one, CUT))), {
            concurrency: 'unbounded',
          });
          return turn < max
            ? round(turn + 1, { role: 'tool', content })
            : Stream.succeed<Said>({ _tag: 'End', text: '', model });
        });

        return Stream.succeed<Said>({ _tag: 'Round' }).pipe(
          Stream.concat(
            // Its calls are answered here: the library ends the whole call on a tool that does not exist.
            chat.streamText({ prompt, toolkit, disableToolCallResolution: true, toolCallValidation: 'deferred' }).pipe(
              Stream.filterMapEffect((part) => {
                switch (part.type) {
                  case 'text-delta':
                    text += part.delta;
                    return Effect.succeed(Result.succeed<Said>({ _tag: 'Text', delta: part.delta }));
                  case 'tool-call':
                    called.push(part);
                    return Effect.succeed(Result.succeed<Said>({ _tag: 'Tool', name: part.name }));
                  case 'error':
                    return Effect.fail(failureOfEvent(part.error));
                  case 'finish':
                    whole = isWhole(part.reason);
                    // The provider broke off, and says no more than that.
                    return part.reason === 'error'
                      ? Effect.fail(AiFailure.make({ code: 'ai_overloaded' }))
                      : Effect.succeed(Result.failVoid);
                  default:
                    return Effect.succeed(Result.failVoid);
                }
              }),
            ),
          ),
          Stream.concat(Stream.unwrap(next)),
        );
      });

    return round(1).pipe(
      Stream.mapError(failed),
      metered({ model, person: call.caller.person, provider, purpose }),
      Stream.provide(layer({ effort, model, purpose })),
    );
  }).pipe(Stream.unwrap);
