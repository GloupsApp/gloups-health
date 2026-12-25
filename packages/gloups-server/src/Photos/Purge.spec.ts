import { fromApiToken } from '@distilled.cloud/cloudflare/Credentials';
import { BunServices } from '@effect/platform-bun';
import { RuntimeContext } from 'alchemy';
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { Array as Arr, ConfigProvider, DateTime, Effect, FileSystem, Redacted, Schema, String as Str } from 'effect';
import { Command } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { purgeCommand } from './Purge.ts';

const NOW = DateTime.makeUnsafe('2026-06-30T12:00:00.000Z');
const ACCOUNT = '00000000000000000000000000000000';
const OBJECTS = `/accounts/${ACCOUNT}/r2/buckets/photos-of-a-test/objects`;

/** Each object's key and how many days ago it was sent. */
const kept = new Map<string, number>();
const jurisdictions = new Set<string | null>();

const Keys = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

const daysAgo = (days: number) => NOW.pipe(DateTime.subtract({ days }));

/** Cloudflare's API for one bucket, two objects a page. */
const answer = Effect.fnUntraced(function* (request: Request) {
  const url = new URL(request.url);
  if (url.pathname !== OBJECTS) return new Response(null, { status: 404 });
  jurisdictions.add(request.headers.get('cf-r2-jurisdiction'));
  if (request.method === 'DELETE') {
    const text = yield* Effect.promise(() => request.text());
    const keys = yield* Schema.decodeEffect(Keys)(text);
    for (const key of keys) kept.delete(key);
    return Response.json({ success: true, errors: [], messages: [], result: [] });
  }
  const from = Number(url.searchParams.get('cursor') ?? 0);
  return Response.json({
    success: true,
    errors: [],
    messages: [],
    result: Arr.map([...kept].slice(from, from + 2), ([key, days]) => ({
      key,
      size: 10,
      last_modified: DateTime.formatIso(daysAgo(days)),
    })),
    result_info: from + 2 < kept.size ? { cursor: `${from + 2}`, is_truncated: true } : {},
  });
});

const cloudflare = Bun.serve({ port: 0, fetch: (request) => Effect.runPromise(answer(request)) });
afterAll(() => cloudflare.stop(true));

/** The owner runs it, on a file copied just now and a list of what meals named so many days ago. */
const run = Effect.fnUntraced(
  function* (
    named: readonly string[],
    options: { listedDaysAgo?: number; apply?: boolean; firstLine?: readonly string[] } = {},
  ) {
    const fs = yield* FileSystem.FileSystem;
    const file = yield* fs.makeTempFileScoped();
    const { firstLine = [DateTime.formatIso(daysAgo(options.listedDaysAgo ?? 0))] } = options;
    yield* fs.writeFileString(file, Arr.join([...firstLine, ...named], '\n'));
    const apply = options.apply === true ? ['--apply'] : [];
    yield* Command.runWith(purgeCommand, { version: 'test' })([
      '--bucket',
      'photos-of-a-test',
      '--named',
      file,
      ...apply,
    ]);
  },
  Effect.scoped,
  Effect.provide([
    fromApiToken({ apiToken: Redacted.make('synthetic'), apiBaseUrl: Str.replace(cloudflare.url.href, /\/$/, '') }),
    FetchHttpClient.layer,
    BunServices.layer,
    RuntimeContext.phantom,
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT } })),
  ]),
);

const OLD_KEY = 'sam/1762300000000-0a1b2c3d4e5f.jpg';

describe('purging photos no meal names', () => {
  beforeEach(() => {
    kept.clear();
    for (const [key, days] of [
      ['sam/named/0.jpg', 30],
      ['sam/named/0.jpg.w160.jpg', 30],
      [OLD_KEY, 60],
      ['sam/orphan/0.jpg', 9],
      // Someone looked at it yesterday: that makes it no younger.
      ['sam/orphan/0.jpg.w480.jpg', 1],
      ['sam/waiting/0.jpg', 7],
      ['sam/left-behind/0.jpg.w160.jpg', 9],
    ] as const)
      kept.set(key, days);
  });

  it('deletes nothing until told to', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run(['sam/named/0.jpg', OLD_KEY]);
        expect(kept.size).toBe(7);
      }),
    ));

  it('then deletes what is over eight days old, with its copies, over every page', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run(['sam/named/0.jpg', OLD_KEY], { apply: true });
        expect([...kept.keys()]).toEqual(['sam/named/0.jpg', 'sam/named/0.jpg.w160.jpg', OLD_KEY, 'sam/waiting/0.jpg']);
        expect([...jurisdictions]).toEqual(['eu']);
      }),
    ));

  it('counts the days from when the meals were read, as another may have come since', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run(['sam/named/0.jpg'], { apply: true, listedDaysAgo: 3 });
        expect([...kept.keys()]).not.toContain(OLD_KEY);
        expect([...kept.keys()]).toContain('sam/orphan/0.jpg');
      }),
    ));

  it('refuses a list that does not say when the meals were read', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        for (const firstLine of [[], [''], ['yesterday'], ['2026-06-30'], ['2126-06-30T12:00:00.000Z']]) {
          const exit = yield* Effect.exit(run(['sam/named/0.jpg', OLD_KEY], { apply: true, firstLine }));
          expect(exit._tag).toBe('Failure');
        }
        expect(kept.size).toBe(7);
      }),
    ));

  it('refuses a list that names nothing: every photo would go', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const exit = yield* Effect.exit(run(['', ' '], { apply: true }));
        expect(exit._tag).toBe('Failure');
        expect(kept.size).toBe(7);
      }),
    ));
});
