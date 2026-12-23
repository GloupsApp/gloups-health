import { describe, expect, it } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Effect, FileSystem, Schema } from 'effect';

import { cases } from './cases.ts';
import { goldenRequests, languagesOf, type Purpose, PURPOSES, requestsFolder } from './golden.ts';

const Request = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.String,
    max_tokens: Schema.Int,
    inference_geo: Schema.String,
    output_config: Schema.Struct({ effort: Schema.String }),
    messages: Schema.Array(Schema.Struct({ role: Schema.String, content: Schema.Unknown })),
    system: Schema.Array(Schema.Struct({ text: Schema.String, cache_control: Schema.optionalKey(Schema.Unknown) })),
    tools: Schema.Struct({ name: Schema.String }).pipe(Schema.Array, Schema.optionalKey),
  }),
);

const SONNET = 'claude-sonnet-5-5';
const TOOLS: Partial<Record<Purpose, string[]>> = {
  coach: ['log_meal', 'fix_meal', 'remove_meal', 'show_plate', 'set_lever', 'read_days', 'read_weights'],
  correction: ['ciqual'],
  photo: ['ciqual'],
  text: ['ciqual'],
};

const asked = Arr.flatMap(cases, (golden) =>
  Arr.map(languagesOf(golden), (language) => ({ golden, id: `${golden.name}.${language}` as const, language })),
);

it('covers the ten purposes', () => {
  expect(new Set(Arr.map(cases, ({ purpose }) => purpose))).toEqual(new Set(PURPOSES));
});

it('keeps the requests of every case, and of nothing else', () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const files = yield* fs.readDirectory(requestsFolder);
    expect(new Set(files)).toEqual(new Set(Arr.map(asked, ({ id }) => `${id}.json`)));
  }).pipe(Effect.provide(BunServices.layer), Effect.runPromise));

describe.each(asked)('$id', ({ golden, id, language }) => {
  const read = goldenRequests(id).pipe(
    Effect.flatMap(Effect.forEach((body) => Schema.decodeEffect(Request)(body), { concurrency: 1 })),
  );

  it('is the call its purpose stands for', () =>
    Effect.gen(function* () {
      const seesPhoto = (golden.call === 'photo' || golden.call === 'correction') && golden.input.image !== undefined;
      for (const request of yield* read) {
        expect(request).toMatchObject({
          inference_geo: 'us',
          max_tokens: 16_000,
          model: seesPhoto ? SONNET : 'claude-haiku-5-5',
          output_config: { effort: golden.purpose === 'photo' ? 'medium' : 'low' },
        });
        expect(Arr.map(request.tools ?? [], ({ name }) => name)).toEqual(TOOLS[golden.purpose] ?? []);
      }
    }).pipe(Effect.runPromise));

  it('caches the French prompt, and asks for English after it', () =>
    Effect.gen(function* () {
      for (const { system } of yield* read) {
        expect(Arr.map(system, ({ cache_control }) => cache_control ?? null)).toEqual(
          language === 'en' ? [{ type: 'ephemeral' }, null] : [{ type: 'ephemeral' }],
        );
        expect(system[0]?.text).not.toContain('# Output language');
        if (language === 'en') expect(system[1]?.text).toContain('# Output language');
      }
    }).pipe(Effect.runPromise));

  it('answers each tool in the next request', () =>
    Effect.gen(function* () {
      const requests = yield* read;
      expect(requests).toHaveLength(golden.answers.length);
      for (const [index, answer] of golden.answers.entries()) {
        if (!('tool' in answer)) continue;
        expect(requests[index + 1]?.messages).toContainEqual({
          content: expect.arrayContaining([expect.objectContaining({ tool_use_id: answer.tool.id, type: 'tool_result' })]),
          role: 'user',
        });
      }
    }).pipe(Effect.runPromise));
});
