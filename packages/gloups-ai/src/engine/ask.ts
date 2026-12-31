import { AiFailure } from '@gloups/domain/Ai/Failure';
import type { Written } from '@gloups/domain/Ai/Written';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { modelSchema } from '../model-schema.ts';
import { itemReader } from './items.ts';
import { type Call, type Engine, rounds, type Said } from './rounds.ts';

/** Room to look things up and answer. */
const MAX_ROUNDS = 3;

interface Parts<Part> {
  readonly key: string;
  readonly item: Schema.Decoder<Part>;
}

/** A question whose answer is an object. */
export interface Question<Whole, Part = never> extends Omit<Call, 'max' | 'mustAnswer'> {
  /** Shown to the model as JSON Schema, and what its answer must decode as. */
  readonly answer: Schema.Decoder<Whole>;
  /** The array of the answer whose items are handed over as they are written. */
  readonly parts?: Parts<Part>;
}

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));

/**
 * The shape is asked for in words. The provider's own way of asking for one
 * changes the prompt, and its answer could not be read as it is written.
 */
export const jsonSystem = ({ answer, system }: Pick<Question<unknown>, 'answer' | 'system'>): string =>
  `${system}\n\nRéponds uniquement avec un objet JSON conforme à ce schéma, sans bloc de code:\n${Result.getOrThrow(answer.pipe(modelSchema, encodeJson))}`;

/** Some answers come in a block of code all the same. */
const unfenced = (text: string): string =>
  pipe(text, Str.trim, Str.replace(/^```(?:json)?\s*/i, ''), Str.replace(/\s*```$/, ''));

/** Follows one attempt, and says which parts its words complete. */
function partReader<Part>({ item, key }: Parts<Part>): (said: Said) => readonly Written<Part, never>[] {
  const decode = Schema.decodeUnknownOption(item);
  let read = itemReader(key);
  let text = '';
  let given = false;

  return (said) => {
    if (said._tag === 'Round') {
      read = itemReader(key);
      text = '';
      // What was written on the way to a tool is not the answer.
      const withdrawn = given;
      given = false;
      return withdrawn ? [{ _tag: 'Restarted' }] : [];
    }
    if (said._tag !== 'Text') return [];
    text += said.delta;
    // Only what looks like the answer is read: a tool call written out as text
    // holds objects too.
    const [first] = Str.trimStart(text);
    if (first !== '{' && first !== '`') return [];
    const parts = Arr.flatMap(read(said.delta), (found) => Option.toArray(decode(found)));
    given ||= parts.length > 0;
    return Arr.map(parts, (part) => ({ _tag: 'Part', part }));
  };
}

/**
 * Asks for an object, and hands over its parts as they are written. About one
 * answer in twelve cannot be used, and the next one almost always can: the
 * model is asked once more, after a `Restarted`.
 */
export const ask = <Whole, Part = never>(question: Question<Whole, Part>) => {
  const call: Call = { ...question, max: MAX_ROUNDS, mustAnswer: true, system: jsonSystem(question) };
  const decode = Schema.decodeUnknownOption(Schema.fromJsonString(question.answer));
  type Answer = Written<Part, Whole>;

  const attempt = (last: boolean): Stream.Stream<Answer, AiFailure, Engine> =>
    Stream.suspend(() => {
      const partsOf = question.parts === undefined ? undefined : partReader(question.parts);
      let unreadable = false;
      return rounds(call).pipe(
        Stream.flatMap((said): Stream.Stream<Answer> => {
          if (said._tag !== 'End') return Stream.fromIterable<Answer>(partsOf?.(said) ?? []);
          const value = decode(unfenced(said.text));
          if (Option.isSome(value)) return Stream.succeed({ _tag: 'Done', value: value.value, model: said.model });
          unreadable = true;
          return Stream.empty;
        }),
        // Once this call has ended: asked from inside it, the next one would count in its time and its outcome.
        Stream.concat(
          Stream.suspend((): ReturnType<typeof attempt> => {
            if (!unreadable) return Stream.empty;
            return last
              ? Stream.fail(AiFailure.make({ code: 'ai_unreadable' }))
              : Stream.concat(Stream.succeed<Answer>({ _tag: 'Restarted' }), attempt(true));
          }),
        ),
      );
    });
  return attempt(false);
};

/** The same question, for who waits for the whole answer. */
export const answerTo = <Whole>(question: Question<Whole>) =>
  ask(question).pipe(
    Stream.runFold(
      () => Option.none<{ readonly model: string; readonly value: Whole }>(),
      (answer, written) => (written._tag === 'Done' ? Option.some({ model: written.model, value: written.value }) : answer),
    ),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.die('An answer ended before it was whole'),
        onSome: (answer) => Effect.succeed(answer),
      }),
    ),
  );
