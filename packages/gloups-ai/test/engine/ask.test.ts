import { describe, expect, it } from 'bun:test';
import type { Written } from '@gloups/domain/Ai/Written';
import { Array as Arr, Deferred, Effect, Fiber, Schema, Stream } from 'effect';

import { answerTo, ask, type Question } from '../../src/engine/ask.ts';
import { defineTool } from '../../src/engine/tool-schema.ts';
import { calls, type Reply, says, stalls } from '../provider-stub.ts';
import { engine, HAIKU, sam, scoped, SONNET } from './engine.ts';

const Food = Schema.Struct({ name: Schema.String });
type Food = typeof Food.Type;
const Plate = Schema.Struct({ title: Schema.String, items: Schema.Array(Food) });
type Plate = typeof Plate.Type;

const question: Question<Plate, Food> = {
  answer: Plate,
  caller: sam,
  effort: 'low',
  parts: { key: 'items', item: Food },
  purpose: 'text',
  system: 'Estime.',
  text: 'du riz',
};
const lookUp = defineTool({
  name: 'lookup',
  description: 'Cherche un aliment.',
  input: Schema.Struct({ food: Schema.String }),
  run: () => Effect.succeed('130 kcal'),
});
const looking = (before?: string) => calls({ id: 'toolu_1', name: 'lookup', input: { food: 'riz' } }, before);

const rice = '{"title":"Riz","items":[{"name":"riz"}]}';
const riz: Written<Food, Plate> = { _tag: 'Part', part: { name: 'riz' } };
const restarted: Written<Food, Plate> = { _tag: 'Restarted' };
const plate: Plate = { title: 'Riz', items: [{ name: 'riz' }] };
const done: Written<Food, Plate> = { _tag: 'Done', model: HAIKU, value: plate };

const run = Effect.fnUntraced(function* (
  replies: readonly Reply[],
  ...[options]: [options?: Partial<Question<Plate, Food>>]
) {
  const { bodies, layer } = yield* engine(replies);
  const written = yield* ask({ ...question, ...options }).pipe(Stream.runCollect, Effect.provide(layer));
  return { bodies, written };
});

describe('ask', () => {
  it('gives the parts as they are written, then the whole', () =>
    Effect.gen(function* () {
      const { written } = yield* run([says('{"title":"Riz","it', 'ems":[{"na', 'me":"riz"}', ']}')]);
      expect(written).toEqual([riz, done]);
    }).pipe(scoped));

  it('gives a part before the answer is over', () =>
    Effect.gen(function* () {
      const { dropped, layer } = yield* engine([stalls('{"title":"Riz","items":[{"name":"riz"},{"na')]);
      const seen = yield* Deferred.make<unknown>();
      const reading = yield* ask(question).pipe(
        Stream.runForEach((written) => Deferred.succeed(seen, written)),
        Effect.provide(layer),
        Effect.forkScoped,
      );
      const first = yield* Deferred.await(seen);
      expect(first).toEqual(riz);
      yield* Fiber.interrupt(reading);
      yield* dropped;
    }).pipe(scoped));

  it('gives only the whole when no part was asked for', () =>
    Effect.gen(function* () {
      const { layer } = yield* engine([says(rice)]);
      const { parts: _, ...whole } = question;
      const written = yield* ask(whole).pipe(Stream.runCollect, Effect.provide(layer));
      expect(written).toEqual([{ _tag: 'Done', model: HAIKU, value: plate }]);
    }).pipe(scoped));

  it('leaves out a part that is not one', () =>
    Effect.gen(function* () {
      const { written } = yield* run([says('{"title":"Riz","items":[{"nom":"riz"},{"name":"riz"}]}'), says(rice)]);
      expect(written).toEqual([riz, restarted, riz, done]);
    }).pipe(scoped));

  it('reads an answer in a block of code', () =>
    Effect.gen(function* () {
      const { bodies, written } = yield* run([says(`\`\`\`json\n${rice}\n\`\`\``)]);
      expect(written).toEqual([riz, done]);
      expect(bodies).toHaveLength(1);
    }).pipe(scoped));

  it('starts over once when the answer is cut short', () =>
    Effect.gen(function* () {
      const { bodies, written } = yield* run([says('{"title":"Riz","items":[{"name":"riz"},{"na'), says(rice)]);
      expect(written).toEqual([riz, restarted, riz, done]);
      // The second time is the same question, with nothing of the first.
      expect(bodies[1]).toBe(bodies[0] ?? 'no request');
    }).pipe(scoped));

  it('starts over once when the answer has another shape', () =>
    Effect.gen(function* () {
      const { written } = yield* run([says('{"items":[]}'), says(rice)]);
      expect(written).toEqual([restarted, riz, done]);
    }).pipe(scoped));

  it('gives up after that', () =>
    Effect.gen(function* () {
      const { bodies, layer } = yield* engine([says('pas du JSON'), says('toujours pas'), says(rice)]);
      const { code } = yield* ask(question).pipe(Stream.runDrain, Effect.flip, Effect.provide(layer));
      expect(code).toBe('ai_unreadable');
      expect(bodies).toHaveLength(2);
    }).pipe(scoped));

  it('does not ask again when the provider refused', () =>
    Effect.gen(function* () {
      const { bodies, layer } = yield* engine([{ status: 429 }, says(rice)]);
      const { code } = yield* ask(question).pipe(Stream.runDrain, Effect.flip, Effect.provide(layer));
      expect(code).toBe('ai_rate_limited');
      expect(bodies).toHaveLength(1);
    }).pipe(scoped));

  it('keeps a tool call written out as text from the reader', () =>
    Effect.gen(function* () {
      const { written } = yield* run([says('<tool_call>', '{"items":[{"name":"intrus"}]}'), says(rice)]);
      expect(written).toEqual([restarted, riz, done]);
    }).pipe(scoped));

  it('withdraws the parts written on the way to a tool', () =>
    Effect.gen(function* () {
      const { bodies, written } = yield* run([looking('{"title":"R","items":[{"name":"riz"},{"na'), says(rice)], {
        tools: [lookUp],
      });
      expect(written).toEqual([riz, restarted, riz, done]);
      expect(bodies).toHaveLength(2);
    }).pipe(scoped));

  it('looks things up three times at most', () =>
    Effect.gen(function* () {
      const { bodies, written } = yield* run([looking(), looking(), says(rice)], { tools: [lookUp] });
      expect(Arr.length(bodies)).toBe(3);
      expect(bodies[2]).toContain('Réponds maintenant');
      expect(written).toEqual([riz, done]);
    }).pipe(scoped));

  it('shows a photo to the model that reads photos', () =>
    Effect.gen(function* () {
      const { bodies, written } = yield* run([says(rice)], {
        image: { data: new Uint8Array([255, 216]), mediaType: 'image/jpeg' },
      });
      expect(bodies[0]).toContain('"data":"/9g="');
      expect(written.at(-1)).toMatchObject({ _tag: 'Done', model: SONNET });
    }).pipe(scoped));
});

describe('answerTo', () => {
  const { parts: _, ...whole } = question;

  it('waits for the whole answer, whatever it took', () =>
    Effect.gen(function* () {
      const { layer } = yield* engine([says('non'), says(rice)]);
      const answer = yield* answerTo(whole).pipe(Effect.provide(layer));
      expect(answer).toEqual({ model: HAIKU, value: plate });
    }).pipe(scoped));

  it('fails with the reason there is none', () =>
    Effect.gen(function* () {
      const { layer } = yield* engine([{ status: 529 }]);
      const { code } = yield* answerTo(whole).pipe(Effect.flip, Effect.provide(layer));
      expect(code).toBe('ai_overloaded');
    }).pipe(scoped));
});
