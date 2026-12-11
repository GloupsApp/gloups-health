import { Effect, Option, Schema, String as Str } from 'effect';
import { dual } from 'effect/Function';

const parseJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/**
 * Pulls complete objects out of the `items` array while the model is still
 * writing the JSON, so the waiting screen can show each food as it lands
 * instead of a spinner.
 *
 * Feed it the raw text deltas; it yields one parsed object per complete entry.
 */
export class IncrementalItemParser {
  constructor(private readonly key = 'items') {}

  private buffer = '';
  private cursor = 0;
  private insideArray = false;
  private depth = 0;
  private objectStart = -1;
  private inString = false;
  private escaped = false;
  private finished = false;

  push(chunk: string): unknown[] {
    if (this.finished) return [];

    this.buffer += chunk;
    const found: unknown[] = [];

    if (!this.insideArray) {
      const arrayStart = this.findArrayStart();
      if (arrayStart === -1) return found;
      this.insideArray = true;
      this.cursor = arrayStart + 1;
    }

    while (this.cursor < this.buffer.length) {
      const character = this.buffer[this.cursor];
      this.cursor += 1;

      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (character === '\\') this.escaped = true;
        else if (character === '"') this.inString = false;
        continue;
      }

      if (character === '"') {
        this.inString = true;
      } else if (character === '{') {
        if (this.depth === 0) this.objectStart = this.cursor - 1;
        this.depth += 1;
      } else if (character === '}') {
        this.depth -= 1;
        if (this.depth === 0 && this.objectStart !== -1) {
          const raw = Str.slice(this.buffer, this.objectStart, this.cursor);
          this.objectStart = -1;
          const parsed = parseJson(raw);
          // A truncated object means the model is still writing; skip it and
          // let the final parse be the source of truth.
          if (Option.isSome(parsed)) found.push(parsed.value);
        }
      } else if (character === ']' && this.depth === 0) {
        this.finished = true;
        break;
      }
    }

    return found;
  }

  private findArrayStart(): number {
    return Str.indexOf(this.buffer, `"${this.key}"`).pipe(
      Option.flatMap((key) => Str.indexOf(this.buffer, '[', key)),
      Option.getOrElse(() => -1),
    );
  }
}

/**
 * Reads an agent's stream with a parser of its own, started afresh when the
 * agent starts its answer over (a null delta).
 */
const itemReader = <E, R>(
  key: string,
  onItem: (found: unknown) => Effect.Effect<void, E, R>,
): ((delta: string | null) => Effect.Effect<void, E, R>) => {
  let parser = new IncrementalItemParser(key);
  return (delta: string | null): Effect.Effect<void, E, R> => {
    if (delta === null) {
      parser = new IncrementalItemParser(key);
      return Effect.void;
    }
    return Effect.forEach(parser.push(delta), onItem, { concurrency: 1, discard: true });
  };
};

export const streamItems: {
  <E, R>(
    onItem: (found: unknown) => Effect.Effect<void, E, R>,
  ): (key: string) => (delta: string | null) => Effect.Effect<void, E, R>;
  <E, R>(key: string, onItem: (found: unknown) => Effect.Effect<void, E, R>): (delta: string | null) => Effect.Effect<void, E, R>;
} = dual(2, itemReader);
