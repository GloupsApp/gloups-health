import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

/**
 * Gemma speaks in two notations of its own that Workers AI does not always
 * hide: a tool call (`call:log_meal{title:<|"|>Riz<|"|>}`), and a thought
 * channel opening (`<|channel>thought\n...<channel|>`, or what is left of it).
 * This turns the calls back into calls and strips the thought channel.
 */
const QUOTE = '<|"|>';

const DATA = 'data: ';

const CHANNEL_OPEN = '<|channel>';
const CHANNEL_CLOSE = '<channel|>';
const THOUGHTS = ['thought\r\n', 'thought\n'] as const;
const MARKERS = [CHANNEL_OPEN, CHANNEL_CLOSE, ...THOUGHTS] as const;

const trimLeadingBreaks = (text: string): string => Str.replace(/^[\r\n]+/u, '')(text);

const anything = Schema.Record(Schema.String, Schema.Unknown);
const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
const json = (value: unknown): string => Result.getOrThrow(encodeJson(value));

const Delta = Schema.StructWithRest(
  Schema.Struct({ content: Schema.String.pipe(Schema.NullOr, Schema.optional) }),
  [anything],
);
const Choice = Schema.StructWithRest(
  Schema.Struct({ delta: Schema.optional(Delta), finish_reason: Schema.String.pipe(Schema.NullOr, Schema.optional) }),
  [anything],
);
/** A line of the answer that carries words, with the rest of it kept as it came. */
const Chunk = Schema.StructWithRest(Schema.Struct({ choices: Schema.NonEmptyArray(Choice) }), [anything]);
const readChunk = Schema.decodeUnknownOption(Schema.fromJsonString(Chunk));

/** An event of its own: without the empty line, the next one would be read as its end. */
const lineOf = (delta: object) => `${DATA}${json({ choices: [{ index: 0, delta, finish_reason: null }] })}\n`;

/** The input of a call, in JSON. What cannot be read stays as it is: the engine tells the model so. */
const inputOf = (written: string): string => {
  const end = Option.getOrElse(Str.lastIndexOf('}')(written), () => -1);
  const pieces = Str.split(Str.slice(0, end + 1)(written), QUOTE);
  return Arr.join(
    Arr.map(pieces, (piece, at) =>
      // Between two quotes are someone's words. Around them, only the names of the fields lack theirs.
      at % 2 === 1 ? json(piece) : Str.replaceAll(/([{,]\s*)([A-Za-z_]\w*)\s*:/gu, '$1"$2":')(piece),
    ),
    '',
  );
};

/** How much of the end of a text could be the beginning of a call. */
const undecided = (text: string, ...[openings]: [openings: readonly string[]]): number =>
  Arr.reduce(openings, 0, (most, opening) => {
    const longest = Arr.findLast(Arr.range(0, Math.min(opening.length, text.length)), (length) =>
      Str.endsWith(text, Str.slice(0, length)(opening)),
    );
    return Math.max(most, Option.getOrElse(longest, () => 0));
  });

type Phase = 'opening' | 'thinking' | 'after-marker' | 'body';

/**
 * Advances through Gemma's leaked thought/channel opening.
 * Once `thought\n` starts a round, buffers until `<channel|>` drops the thought;
 * if the round ends with no `<channel|>`, flushes the words as the reply.
 */
const advanceOpening = (
  input: string,
  startPhase: Phase,
  startStripped: boolean,
  over: boolean,
): { readonly text: string; readonly phase: Phase; readonly stripped: boolean; readonly wait: boolean } => {
  let text = input;
  let phase = startPhase;
  let stripped = startStripped;

  for (;;) {
    if (phase === 'opening') {
      if (Str.startsWith(text, CHANNEL_OPEN)) {
        text = Str.slice(CHANNEL_OPEN.length)(text);
        stripped = true;
        continue;
      }
      if (Str.startsWith(text, CHANNEL_CLOSE)) {
        text = Str.slice(CHANNEL_CLOSE.length)(text);
        stripped = true;
        continue;
      }
      const thought = Arr.findFirst(THOUGHTS, (one) => Str.startsWith(text, one));
      if (Option.isSome(thought)) {
        text = Str.slice(thought.value.length)(text);
        stripped = true;
        phase = 'thinking';
        continue;
      }
      if (stripped && (Str.startsWith(text, '\r') || Str.startsWith(text, '\n'))) {
        text = Str.slice(1)(text);
        continue;
      }
      const pending = text === '' || Arr.some(MARKERS, (one) => Str.startsWith(one, text));
      if (pending && !over) return { text, phase, stripped, wait: true };
      phase = 'body';
      break;
    }

    if (phase === 'thinking') {
      const close = Str.indexOf(CHANNEL_CLOSE)(text);
      if (Option.isSome(close)) {
        text = Str.slice(close.value + CHANNEL_CLOSE.length)(text);
        phase = 'after-marker';
        continue;
      }
      if (!over) return { text, phase, stripped, wait: true };
      // Workers AI occasionally strips `<channel|>` and leaves bare `thought\n` ahead of the real reply.
      text = trimLeadingBreaks(text);
      phase = 'body';
      break;
    }

    if (phase === 'after-marker') {
      text = trimLeadingBreaks(text);
      if (text === '' && !over) return { text, phase, stripped, wait: true };
      phase = 'body';
      break;
    }

    break;
  }

  return { text, phase, stripped, wait: false };
};

interface State {
  /** Words not passed on yet. */
  readonly held: string;
  /** Whether a call has begun in them. */
  readonly calling: boolean;
  /** Where the round is in stripping Gemma's leaked thought/channel opening. */
  readonly phase: Phase;
  /** Whether an opening marker has already been stripped in this round. */
  readonly stripped: boolean;
}

const INITIAL: State = { held: '', calling: false, phase: 'opening', stripped: false };

/** The lines of an answer, with Gemma's leaked thought channel stripped and calls written as words restored. */
export const repaired = (tools: readonly string[]) => {
  const hasTools = Arr.isReadonlyArrayNonEmpty(tools);
  const openings = hasTools ? Arr.flatMap(tools, (name) => [`call:${name}{`, `${name}{`]) : [];
  const call = hasTools ? new RegExp(`(?:call:)?(${Arr.join(tools, '|')})(?=\\{)`, 'u') : null;

  const wordsOf = (content: string) => (content === '' ? [] : [lineOf({ content })]);
  /** What is left once the answer is over: its last words, or the calls it held. */
  const settled = ({ calling, held }: State): readonly string[] => {
    if (!calling || call === null) return wordsOf(held);
    const [, ...parts] = Str.split(held, call);
    return Arr.map(Arr.chunksOf(parts, 2), ([name, written = ''], index) =>
      lineOf({
        tool_calls: [
          { index, id: `restored-${index}`, type: 'function', function: { name, arguments: inputOf(written) } },
        ],
      }),
    );
  };

  return <E, R>(lines: Stream.Stream<string, E, R>) =>
    lines.pipe(
      Stream.mapAccum(
        (): State => INITIAL,
        (state, line): readonly [State, readonly string[]] => {
          const chunk = Str.startsWith(line, DATA) ? readChunk(Str.slice(DATA.length)(line)) : Option.none();
          if (Option.isNone(chunk)) return [state, [line]];
          const [{ delta, finish_reason: ending }] = chunk.value.choices;
          const content = delta?.content ?? '';
          const over = typeof ending === 'string';
          if (content === '' && !over) return [state, [line]];

          let text = state.held + content;
          let { phase, stripped } = state;
          if (phase !== 'body') {
            const after = advanceOpening(text, phase, stripped, over);
            text = after.text;
            phase = after.phase;
            stripped = after.stripped;
            if (after.wait) return [{ held: text, calling: false, phase, stripped }, []];
          }

          const at = call === null ? Option.none() : state.calling ? Option.some(0) : Str.search(call)(text);
          const calling = Option.isSome(at);
          const said = Option.getOrElse(at, () => text.length - undecided(text, openings));
          const next: State = { held: Str.slice(said)(text), calling, phase, stripped };
          const passed = state.calling ? [] : wordsOf(Str.slice(0, said)(text));
          if (!over) return [next, passed];
          const last = json({
            ...chunk.value,
            choices: [{ ...chunk.value.choices[0], delta: { ...delta, content: '' } }],
          });
          return [INITIAL, [...passed, ...settled(next), `${DATA}${last}`]];
        },
        { onHalt: settled },
      ),
    );
};
