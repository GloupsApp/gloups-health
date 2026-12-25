import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

/**
 * Gemma speaks in two notations of its own that Workers AI does not always
 * hide: a tool call (`call:log_meal{title:<|"|>Riz<|"|>}`), and an empty
 * thought opening (`<|channel>thought\n<channel|>`, or what is left of it).
 * This turns the calls back into calls and strips the opening markers.
 */
const QUOTE = '<|"|>';

const DATA = 'data: ';

const MARKERS = ['<|channel>', '<channel|>', 'thought\r\n', 'thought\n'] as const;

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

/** Strips Gemma's empty-thought markers from the start of a round. `pending` holds while more of a marker could arrive. */
const stripOpening = (
  text: string,
  stripped: boolean,
): { readonly text: string; readonly stripped: boolean; readonly pending: boolean } => {
  let rest = text;
  let cut = stripped;
  for (;;) {
    const marker = Arr.findFirst(MARKERS, (one) => Str.startsWith(rest, one));
    if (Option.isSome(marker)) {
      rest = Str.slice(marker.value.length)(rest);
      cut = true;
      continue;
    }
    if (cut && (Str.startsWith(rest, '\r') || Str.startsWith(rest, '\n'))) {
      rest = Str.slice(1)(rest);
      continue;
    }
    break;
  }
  const pending = rest === '' || Arr.some(MARKERS, (one) => Str.startsWith(one, rest));
  return { text: rest, stripped: cut, pending };
};

interface State {
  /** Words not passed on yet. */
  readonly held: string;
  /** Whether a call has begun in them. */
  readonly calling: boolean;
  /** Whether the round is still at its opening, where empty-thought markers can leak. */
  readonly opening: boolean;
  /** Whether an opening marker has already been stripped in this round. */
  readonly stripped: boolean;
}

const INITIAL: State = { held: '', calling: false, opening: true, stripped: false };

/** The lines of an answer, with Gemma's leaked opening markers stripped and calls written as words restored. */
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
          let { opening, stripped } = state;
          if (opening) {
            const after = stripOpening(text, stripped);
            text = after.text;
            stripped = after.stripped;
            if (after.pending && !over) return [{ held: text, calling: false, opening: true, stripped }, []];
            opening = false;
          }

          const at = call === null ? Option.none() : state.calling ? Option.some(0) : Str.search(call)(text);
          const calling = Option.isSome(at);
          const said = Option.getOrElse(at, () => text.length - undecided(text, openings));
          const next: State = { held: Str.slice(said)(text), calling, opening, stripped };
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
