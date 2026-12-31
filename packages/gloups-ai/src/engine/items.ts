import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

const parseJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** Where the array under `key` opens, once it has been written. */
const openingOf = (written: string, key: string) =>
  Str.indexOf(written, `"${key}"`).pipe(Option.flatMap((at) => Str.indexOf(written, '[', at)));

/**
 * Reads the objects of one array out of JSON still being written, so each can
 * be shown as it lands. The function it answers takes the next words and gives
 * the objects they complete.
 */
export function itemReader(key: string): (words: string) => readonly unknown[] {
  let written = '';
  let cursor = -1;
  let depth = 0;
  let start = 0;
  let inString = false;
  let escaped = false;
  let ended = false;

  return (words) => {
    if (ended) return [];
    written += words;
    if (cursor === -1) {
      const opening = openingOf(written, key);
      if (Option.isNone(opening)) return [];
      cursor = opening.value + 1;
    }

    const found: unknown[] = [];
    for (; cursor < written.length && !ended; cursor += 1) {
      const character = written[cursor];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
      } else if (character === '"') {
        inString = true;
      } else if (character === '{') {
        if (depth === 0) start = cursor;
        depth += 1;
      } else if (character === '}') {
        depth -= 1;
        // One that is not JSON is left out: the whole answer is what counts.
        if (depth === 0) found.push(...Option.toArray(parseJson(Str.slice(written, start, cursor + 1))));
      } else if (character === ']' && depth === 0) {
        ended = true;
      }
    }
    return found;
  };
}
