import { describe, expect, it } from 'bun:test';
import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import { MealReader, type TextRequest } from '@gloups/domain/Ai/MealReader';
import { SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import { CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import { MacroWriter } from '@gloups/domain/Ai/MacroWriter';
import { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import { TipWriter } from '@gloups/domain/Ai/TipWriter';
import { Array as Arr, ConfigProvider, Context, Effect, Layer, Schema, Stream, String as Str } from 'effect';
import { HttpClient, type HttpClientRequest, HttpClientResponse } from 'effect/http';

import { type AiLayer, AiLive } from '../src/live.ts';
import { AiScripted } from '../src/scripted.ts';
import { HAIKU, sam, scoped, SONNET } from './engine/engine.ts';

const now = Date.UTC(2026, 10, 18, 6, 30);
const record = { timeZone: 'Europe/Paris', corrections: [], meals: [], fixes: [] };
const croissant: TextRequest = { ...sam, text: 'un croissant', eatenAt: now, record };

const Asked = Schema.fromJsonString(Schema.Struct({ model: Schema.String }));

/** Where a request goes, and what it says of us. */
const seen = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
  const { body, headers, url } = request;
  const text = body._tag === 'Uint8Array' ? new TextDecoder().decode(body.body) : '';
  const { model } = yield* Effect.orDie(Schema.decodeEffect(Asked)(text));
  return { agent: headers['user-agent'], key: headers['x-api-key'], model, url };
});

/** The ports as an environment makes them, over a provider that refuses everything and notes what it was asked. */
const wired = Effect.fnUntraced(function* (env: Record<string, string>) {
  const asked: Effect.Success<ReturnType<typeof seen>>[] = [];
  const client = HttpClient.make((request) =>
    seen(request).pipe(
      Effect.map((one) => {
        asked.push(one);
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 429 }));
      }),
    ),
  );
  const server = Layer.mergeAll(
    Layer.succeed(HttpClient.HttpClient, client),
    Layer.succeed(SpendLedger, { record: () => Effect.void }),
    Layer.succeed(EstimateCache, { read: () => Effect.succeedNone, write: () => Effect.void }),
  );
  const ports = yield* AiLive.pipe(
    Layer.provide(server),
    Layer.build,
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env })),
  );
  const meals = Context.get(ports, MealReader);
  const words = yield* Effect.flip(meals.text(croissant));
  const photo = yield* meals
    .photo({ ...sam, eatenAt: now, image: new Uint8Array([255, 216]), mediaType: 'image/jpeg', record })
    .pipe(Stream.runDrain, Effect.flip);
  return { asked, codes: [words.code, photo.code], ports };
});

describe('the ports over the provider', () => {
  it('need a key and nothing else', () =>
    Effect.gen(function* () {
      const { asked, codes } = yield* wired({ ANTHROPIC_API_KEY: 'synthetic-key' });
      const known = { agent: 'gloups-api/1.0', key: 'synthetic-key', url: 'https://api.anthropic.com/v1/messages' };
      expect(Arr.map(asked, ({ url, ...one }) => ({ ...one, url: Str.replace(/\?.*/, '')(url) }))).toEqual([
        { ...known, model: HAIKU },
        { ...known, model: SONNET },
      ]);
      expect(codes).toEqual(['ai_rate_limited', 'ai_rate_limited']);
    }).pipe(Effect.orDie, scoped));

  it('go where they are told, to the models they are told', () =>
    Effect.gen(function* () {
      const { asked } = yield* wired({
        ANTHROPIC_API_KEY: 'synthetic-key',
        ANTHROPIC_API_URL: 'http://127.0.0.1:9',
        ANTHROPIC_MODEL: 'words-model',
        ANTHROPIC_PHOTO_MODEL: 'photo-model',
      });
      expect(Arr.map(asked, ({ model }) => model)).toEqual(['words-model', 'photo-model']);
      expect(asked[0]?.url).toStartWith('http://127.0.0.1:9/');
    }).pipe(Effect.orDie, scoped));

  it('take an empty setting as one that is not set', () =>
    Effect.gen(function* () {
      const env = { ANTHROPIC_API_KEY: 'synthetic-key', ANTHROPIC_API_URL: '', ANTHROPIC_MODEL: '', ANTHROPIC_PHOTO_MODEL: '' };
      const { asked } = yield* wired(env);
      expect(Arr.map(asked, ({ model }) => model)).toEqual([HAIKU, SONNET]);
      expect(asked[0]?.url).toStartWith('https://api.anthropic.com/');
    }).pipe(Effect.orDie, scoped));

  for (const [without, env] of [['no key', {}], ['an empty one', { ANTHROPIC_API_KEY: '' }]] as const) {
    it(`ask nothing with ${without}`, () =>
      Effect.gen(function* () {
        const { asked, codes } = yield* wired(env);
        expect(asked).toEqual([]);
        expect(codes).toEqual(['ai_credential_invalid', 'ai_credential_invalid']);
      }).pipe(Effect.orDie, scoped));
  }

  it('are all there, and the scripted ones stand in for them', () =>
    Effect.gen(function* () {
      const { ports } = yield* wired({});
      const either: readonly AiLayer[] = [AiLive, AiScripted];
      expect(either).toHaveLength(2);
      const scripted = yield* Layer.build(AiScripted);
      for (const port of [CoachVoice, MacroWriter, MealReader, PlanWriter, TipWriter]) {
        expect(ports.mapUnsafe.has(port.key)).toBe(true);
        expect(scripted.mapUnsafe.has(port.key)).toBe(true);
      }
    }).pipe(Effect.orDie, scoped));
});
