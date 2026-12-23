import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Schema, Stream, String as Str } from 'effect';

import { type Call, rounds } from '../../src/engine/rounds.ts';
import { defineTool } from '../../src/engine/tool-schema.ts';
import { breaks, calls, cut, type Reply, says, stalls } from '../provider-stub.ts';
import { engine, sam, scoped } from './engine.ts';

const lookUp = defineTool({
  name: 'lookup',
  description: 'Cherche un aliment.',
  input: Schema.Struct({ food: Schema.String }),
  run: ({ food }) => Effect.succeed(`${food}: 130 kcal`),
});
const call = (options: Partial<Call> = {}): Call => ({
  caller: sam,
  effort: 'low',
  max: 3,
  mustAnswer: false,
  purpose: 'coach',
  system: 'Tu es le coach.',
  text: 'Que manger ?',
  tools: [lookUp],
  ...options,
});
const looking = (id: string, before?: string) => calls({ id, name: 'lookup', input: { food: 'riz' } }, before);
const LAST = 'Réponds maintenant avec ce que tu sais';

/** Everything said, and the requests it took. */
const run = Effect.fnUntraced(function* (replies: readonly Reply[], ...[options]: [options?: Partial<Call>]) {
  const { bodies, layer } = yield* engine(replies);
  const said = yield* rounds(call(options)).pipe(Stream.runCollect, Effect.provide(layer));
  return { bodies, said };
});
/** Why it failed. */
const refusal = Effect.fnUntraced(function* (reply: Reply) {
  const { bodies, layer } = yield* engine([reply]);
  const { code } = yield* rounds(call()).pipe(Stream.runDrain, Effect.flip, Effect.provide(layer));
  return { asked: bodies.length, code };
});

describe('rounds', () => {
  it('go on until the model answers without a tool', () =>
    Effect.gen(function* () {
      const { bodies, said } = yield* run([looking('a', 'Je regarde'), looking('b'), says('Du ', 'riz.')]);
      expect(said).toEqual([
        { _tag: 'Round' },
        { _tag: 'Text', delta: 'Je regarde' },
        { _tag: 'Tool', name: 'lookup' },
        { _tag: 'Round' },
        { _tag: 'Tool', name: 'lookup' },
        { _tag: 'Round' },
        { _tag: 'Text', delta: 'Du ' },
        { _tag: 'Text', delta: 'riz.' },
        { _tag: 'End', model: 'claude-haiku-5-5', text: 'Du riz.' },
      ]);
      expect(bodies).toHaveLength(3);
      expect(bodies[1]).toContain('riz: 130 kcal');
      // A conversation is never told to stop looking.
      expect(bodies[2]).not.toContain(LAST);
    }).pipe(scoped));

  it('ask for the answer on the last one, with the tools still there', () =>
    Effect.gen(function* () {
      const { bodies } = yield* run([looking('a'), looking('b'), says('{}')], { mustAnswer: true });
      expect(Arr.map(bodies, (body) => Str.includes(body, LAST))).toEqual([false, false, true]);
      expect(bodies[2]).toContain('"tools":');
    }).pipe(scoped));

  it('never ask for it when there is only one', () =>
    Effect.gen(function* () {
      const { bodies } = yield* run([says('{}')], { max: 1, mustAnswer: true });
      expect(bodies[0]).not.toContain(LAST);
    }).pipe(scoped));

  it('end without a word when each of them called a tool', () =>
    Effect.gen(function* () {
      const { bodies, said } = yield* run([looking('a'), looking('b', 'Encore un')], { max: 2 });
      expect(said.at(-1)).toEqual({ _tag: 'End', model: 'claude-haiku-5-5', text: '' });
      expect(bodies).toHaveLength(2);
    }).pipe(scoped));

  it('say what they heard when the connection closes early', () =>
    Effect.gen(function* () {
      const { said } = yield* run([cut('Du riz')]);
      expect(said.at(-1)).toMatchObject({ _tag: 'End', text: 'Du riz' });
    }).pipe(scoped));
});

describe('a refusal', () => {
  for (const [status, code] of [
    [400, 'ai_failed'],
    [401, 'ai_credential_invalid'],
    [402, 'ai_rate_limited'],
    [403, 'ai_credential_invalid'],
    [404, 'ai_failed'],
    [413, 'ai_failed'],
    [429, 'ai_rate_limited'],
    [500, 'ai_overloaded'],
    [503, 'ai_overloaded'],
    [529, 'ai_overloaded'],
  ] as const) {
    it(`with status ${status} reads as ${code}, and is not tried again`, () =>
      Effect.gen(function* () {
        const refused = yield* refusal({ status });
        expect(refused).toEqual({ asked: 1, code });
      }).pipe(scoped));
  }

  for (const [type, code] of [
    ['rate_limit_error', 'ai_rate_limited'],
    ['billing_error', 'ai_rate_limited'],
    ['authentication_error', 'ai_credential_invalid'],
    ['permission_error', 'ai_credential_invalid'],
    ['api_error', 'ai_overloaded'],
    ['overloaded_error', 'ai_overloaded'],
    ['timeout_error', 'ai_overloaded'],
    ['invalid_request_error', 'ai_failed'],
  ] as const) {
    it(`midway, ${type}, is not taken for an answer`, () =>
      Effect.gen(function* () {
        const refused = yield* refusal(breaks(type, 'Du riz'));
        expect(refused).toEqual({ asked: 1, code });
      }).pipe(scoped));
  }

  it('of the connection reads as ai_overloaded', () =>
    Effect.gen(function* () {
      const { layer, server } = yield* engine([]);
      yield* Effect.promise(() => server.stop(true));
      const { code } = yield* rounds(call()).pipe(Stream.runDrain, Effect.flip, Effect.provide(layer));
      expect(code).toBe('ai_overloaded');
    }).pipe(scoped));
});

describe('a request', () => {
  it('names itself, carries the key, and no trace of ours', () =>
    Effect.gen(function* () {
      const { headers, layer } = yield* engine([says('Bonjour')]);
      yield* rounds(call()).pipe(Stream.runDrain, Effect.provide(layer), Effect.withSpan('ours'));
      expect(headers[0]?.get('user-agent')).toBe('gloups-api/1.0');
      expect(headers[0]?.get('x-api-key')).toBe('synthetic-key');
      expect(headers[0]?.get('traceparent')).toBeNull();
      expect(headers[0]?.get('b3')).toBeNull();
    }).pipe(scoped));

  it('is never made without a key', () =>
    Effect.gen(function* () {
      const { bodies, layer, spent } = yield* engine([says('Bonjour')], '');
      const { code } = yield* rounds(call()).pipe(Stream.runDrain, Effect.flip, Effect.provide(layer));
      expect(code).toBe('ai_credential_invalid');
      expect(bodies).toEqual([]);
      expect(spent).toEqual([]);
    }).pipe(scoped));

  it('is dropped when who asked goes, even while the model says nothing', () =>
    Effect.gen(function* () {
      const { dropped, layer } = yield* engine([stalls('Du riz')]);
      yield* rounds(call()).pipe(
        Stream.filter(({ _tag }) => _tag === 'Text'),
        Stream.runHead,
        Effect.provide(layer),
      );
      yield* dropped;
    }).pipe(scoped));
});
