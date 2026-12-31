import { describe, expect } from 'bun:test';
import { tmpdir } from 'node:os';
import * as Domain from '@alchemy.run/domain';
import * as Test from '@alchemy.run/test/Bun';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { PersonId } from '@gloups/domain/Person.id';
import { Session } from '@gloups/domain/Session.middleware';
import * as Alchemy from 'alchemy';
import { hashPassword } from 'better-auth/crypto';
import { Array as Arr, Clock, Config, ConfigProvider, Effect, Exit, Layer, Order, Schedule, Scope, Stream, String as Str } from 'effect';
import { Digest } from 'effect/crypto';
import { FetchHttpClient, Headers, HttpClient, HttpClientRequest } from 'effect/http';
import { RpcMiddleware } from 'effect/rpc';
import { digestToken } from '../../src/Identity/AgentToken.ts';
import { ApiStack, configured, providers, SECRETS } from '../stack.ts';
import { put, ran, startOldDatabase } from './old-database.ts';
import { ada, AGENT_TOKEN, bob, cara, emailOf, manyDays, otherRows, PASSWORD, peopleRows, SESSION_TOKEN } from './people.ts';

/*
 * The whole move, as docs/cutover.md has the owner do it: the script against a
 * PostgreSQL of the old server's own migrations, and the API as it is deployed.
 */

const API = 'https://api.gloups.app';
const IMPORT_SECRET = 'synthetic-import-secret';
const OWNER_SECRET = 'synthetic-owner-secret';
const STAGE = 'staging-import';

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({ providers, state: Alchemy.inMemoryState(), dev: true });

const HALFWAY = 'staging-halfway';

const deployed = (cutover: 'importing' | 'open', stage = STAGE) =>
  deploy(ApiStack, { stage }).pipe(
    configured({
      BETTER_AUTH_SECRET: SECRETS.BETTER_AUTH_SECRET,
      // Agents' tokens are bound to the address production has always had. A
      // rehearsal has its own: they move there too, and open nothing.
      ...(stage === HALFWAY ? {} : { BETTER_AUTH_URL: API }),
      GLOUPS_WEB_URL: 'https://my.gloups.app',
      GLOUPS_CUTOVER: cutover,
      GLOUPS_IMPORT_SECRET: IMPORT_SECRET,
      GLOUPS_OWNER_SECRET: OWNER_SECRET,
      // A plate nobody can read stays on its day, with its photo.
      GLOUPS_AI_SCRIPT: 'failing',
    }),
    Effect.map(({ api }) => new URL(api).origin),
  );
afterAll(destroy(ApiStack, { stage: STAGE }));

/** Its own, since `destroy` closes the one the tests share. */
const container = Scope.makeUnsafe();
const old = beforeAll(startOldDatabase.pipe(Scope.provide(container)), { timeout: 120_000 });
afterAll(Scope.close(container, Exit.void));

/** Everything the scripts said, over all the tests. */
const said: string[] = [];

const SCRIPTS = `${import.meta.dirname}/../../scripts`;
const HOST = Effect.runSync(
  Config.all({ PATH: Config.String('PATH'), HOME: Config.String('HOME') }).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()),
  ),
);

const script = (file: string, args: readonly string[], env: Readonly<Record<string, string>>) =>
  ran({ command: ['bun', `${SCRIPTS}/${file}`, ...args], env: { ...HOST, ...env } }).pipe(Effect.tap(({ out }) => Effect.sync(() => said.push(out))));
const importEnv = Effect.map(old, ({ url }) => ({ NEON_DATABASE_URL: url, GLOUPS_IMPORT_SECRET: IMPORT_SECRET }));
const importing = (...args: readonly string[]) =>
  Effect.flatMap(importEnv, (env) => script('import-neon/main.ts', args, env));

/** The same, killed as soon as it says something like this. */
const stoppedAt = Effect.fnUntraced(function* (line: RegExp, ...args: readonly string[]) {
  const env = yield* importEnv;
  const child = Bun.spawn(['bun', `${SCRIPTS}/import-neon/main.ts`, ...args], {
    env: { ...HOST, ...env },
    stdout: 'pipe',
    stderr: 'ignore',
  });
  yield* Stream.fromReadableStream({ evaluate: () => child.stdout, onError: () => 'closed' as const }).pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.takeUntil((said) => line.test(said)),
    Stream.runDrain,
    Effect.orDie,
  );
  child.kill('SIGKILL');
  const code = yield* Effect.promise(() => child.exited);
  expect(code).not.toBe(0);
});

type Services = Effect.Services<ReturnType<typeof deploy>> | Scope.Scope;
const run = <A, E>(name: string, effect: () => Effect.Effect<A, E, Services>) =>
  test(name, Effect.scoped(Effect.suspend(effect)), { timeout: 240_000 });

const send = (method: 'GET' | 'POST', url: string, call: { headers?: Record<string, string>; json?: unknown } = {}) =>
  HttpClientRequest.make(method)(url, { headers: call.headers ?? {} }).pipe(
    (request) => (call.json === undefined ? request : HttpClientRequest.bodyJsonUnsafe(request, call.json)),
    HttpClient.execute,
    Effect.provide(FetchHttpClient.layer),
  );

/** The app of someone whose session is from the old server, or from this one. */
const app = (origin: string, token: string) =>
  GloupsApi.client.pipe(
    Effect.provide(
      Layer.merge(
        Domain.protocolHttp(`${origin}/api`).pipe(Layer.provide(FetchHttpClient.layer)),
        RpcMiddleware.layerClient(Session, ({ next, request }) =>
          next({ ...request, headers: Headers.set(request.headers, 'authorization', `Bearer ${token}`) }),
        ),
      ),
    ),
  );

/** The bearer the app holds: the session, and what the server signed it with. */
const signed = Effect.gen(function* () {
  const utf8 = new TextEncoder();
  const hmac = { name: 'HMAC', hash: 'SHA-256' };
  const key = yield* Effect.promise(() =>
    crypto.subtle.importKey('raw', utf8.encode(SECRETS.BETTER_AUTH_SECRET), hmac, false, ['sign']),
  );
  const signature = yield* Effect.promise(() => crypto.subtle.sign('HMAC', key, utf8.encode(SESSION_TOKEN)));
  return `${SESSION_TOKEN}.${Buffer.from(signature).toString('base64')}`;
});

const signIn = (origin: string, person: string) =>
  send('POST', `${origin}/api/auth/sign-in/email`, { json: { email: emailOf(person), password: PASSWORD } });

const sql = (statement: string) => Effect.flatMap(old, ({ run: write }) => write(statement));

/** What no line may hold: words, weights, addresses, secrets. */
const PRIVATE = [
  'example.test', 'synthetic plate', 'synthetic food', 'synthetic word', 'coriandre', 'complet', '68.1', '63.4',
  SESSION_TOKEN, AGENT_TOKEN, IMPORT_SECRET, OWNER_SECRET, 'postgres:synthetic',
];

describe('the move', () => {
  run('is rehearsed against the old database alone, and names what does not fit', () =>
    Effect.gen(function* () {
      const password = yield* Effect.promise(() => hashPassword(PASSWORD));
      const agentToken = yield* digestToken(AGENT_TOKEN).pipe(Effect.provide(Digest.layerWebCrypto));
      const database = yield* old;
      const nobody = yield* importing('--dry-run');
      expect(nobody).toMatchObject({ code: 1, out: expect.stringContaining('users is empty') });
      yield* put(database, peopleRows({ bobEmail: null }));
      yield* put(database, manyDays);
      yield* put(database, otherRows({ password, agentToken, resource: `${API}/mcp` }));
      // Signing in rewrites the row of that way in, and PostgreSQL then gives it last.
      yield* sql("UPDATE account SET updated_at = now() WHERE id = 'a-ada'");

      const refused = yield* importing('--dry-run');
      expect(refused).toMatchObject({ code: 1, out: expect.stringContaining('users bob has no email address') });
      yield* sql(`UPDATE users SET email = '${emailOf(bob)}' WHERE id = 'bob'`);

      const fits = yield* importing('--dry-run');
      expect(fits.out).toContain('3 people can move');
      expect(fits.out).toContain('1 left behind');
      expect(fits.code).toBe(0);
    }),
  );

  run('stops at a table or a column nobody decided about', () =>
    Effect.gen(function* () {
      yield* sql('CREATE TABLE added_since (id text)');
      yield* sql('ALTER TABLE meal ADD COLUMN rating integer');
      const stopped = yield* importing('--dry-run');
      yield* sql('DROP TABLE added_since');
      yield* sql('ALTER TABLE meal DROP COLUMN rating');
      expect(stopped.code).toBe(1);
      expect(stopped.out).toContain('added_since is a table nobody decided about');
      expect(stopped.out).toContain('meal.rating is a column nobody decided about');
    }),
  );

  run('copies everything once, however often it is run, and proves it', () =>
    Effect.gen(function* () {
      const origin = yield* deployed('importing');
      const at = ['--api', origin];

      const before = yield* importing('--verify', ...at, '--without-photos');
      expect(before.code).toBe(1);
      expect(before.out).toContain('user differs: 3 rows in the old database, 0 in the new one');
      expect(before.out).toContain('is not there');

      const first = yield* importing('--apply', ...at);
      expect(first.out).toContain('user                                  3 written of 3 rows');
      expect(first.code).toBe(0);
      const again = yield* importing('--apply', ...at);
      expect(again.out).toContain('\n0 written.');
      expect(again.code).toBe(0);

      const same = yield* importing('--verify', ...at, '--without-photos');
      expect(same.out).toContain('Everything is the same.');
      expect(same.code).toBe(0);
      // The bucket of a rehearsal holds none.
      const photos = yield* importing('--verify', ...at);
      expect(photos.out).toContain('photo ada/1765368000000-0a1b2c.jpg is not in the bucket');
      expect(photos.code).toBe(1);
    }),
  );

  run('says which table differs once one value of it does', () =>
    Effect.gen(function* () {
      const origin = yield* deployed('importing');
      const verify = importing('--verify', '--api', origin, '--without-photos');
      yield* sql("UPDATE weight_entry SET kg = kg + 0.1 WHERE id = 'cw-7'");
      yield* sql("UPDATE session SET expires_at = expires_at + interval '1 millisecond'");
      yield* sql("UPDATE meal_item SET name = 'synthetic other' WHERE id = 'c-9-1'");
      const changed = yield* verify;
      yield* sql("UPDATE weight_entry SET kg = kg - 0.1 WHERE id = 'cw-7'");
      yield* sql("UPDATE session SET expires_at = expires_at - interval '1 millisecond'");
      yield* sql("UPDATE meal_item SET name = 'synthetic food' WHERE id = 'c-9-1'");
      expect(changed.code).toBe(1);
      expect(changed.out).toContain('session differs');
      expect(changed.out).toMatch(/Body \S+ \(from .*weight_entry.*\) does not hold what the old database holds now/u);
      expect(changed.out).toContain(`the export of ${cara} differs in weighIns (1 of 80, now 80)`);
      expect(changed.out).toContain(`the export of ${cara} differs in meals (1 of 160, now 160)`);
      expect(changed.out).toContain('5 problems. Do not open the new server.');
      // Put back, it is the same again: nothing was written by looking, and no policy woke in between.
      const restored = yield* verify;
      expect(restored.out).toContain('Everything is the same.');
    }),
  );

  run('goes on from wherever it was stopped', () =>
    Effect.gen(function* () {
      const origin = yield* Effect.acquireRelease(deployed('importing', HALFWAY), () =>
        Effect.ignore(destroy(ApiStack, { stage: HALFWAY })),
      );
      const args = ['--api', origin];
      yield* stoppedAt(/bob +\d+ written/u, '--apply', ...args);
      const half = yield* importing('--verify', ...args, '--without-photos');
      expect(half.code).toBe(1);
      const rest = yield* importing('--apply', ...args);
      expect(rest.code).toBe(0);
      expect(rest.out).not.toContain('\n0 written.');
      const same = yield* importing('--verify', ...args, '--without-photos');
      expect(same.out).toContain('Everything is the same.');
    }),
  );
});

describe('the new server, once open', () => {
  run('lets everyone in as before, and takes no more imports', () =>
    Effect.gen(function* () {
      const origin = yield* deployed('open');
      const signedIn = yield* signIn(origin, ada);
      expect(signedIn.status).toBe(200);

      // The session the app held before.
      const bearer = yield* signed;
      const journal = yield* app(origin, bearer);
      const person = PersonId.make(ada);
      const day = yield* journal.DaySheet.get(dayOf(person, '2026-12-10'));
      expect(day).toMatchObject({ meals: [{ id: 'photo', source: 'photo', eatenAt: Date.parse('2026-12-10T11:30:00.000Z') }] });
      const talk = yield* journal.Conversation.get(person);
      expect(talk?.turns[2]?.meals[0]).toMatchObject({ id: 'taken-back', undone: true });

      const asAgent = (token: string) =>
        send('POST', `${origin}/mcp`, {
          headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
          json: {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'synthetic', version: '1' } },
          },
        });
      const agent = yield* asAgent(AGENT_TOKEN);
      expect(agent.status).toBe(200);
      const stranger = yield* asAgent('another');
      expect(stranger.status).toBe(401);

      const late = yield* importing('--apply', '--api', origin);
      expect(late).toMatchObject({ code: 1, out: expect.stringContaining('answered 503: it is not importing') });
    }),
  );

  run('lists every photo a meal or an unread plate names, and no list at all when it cannot', () =>
    Effect.gen(function* () {
      const origin = yield* deployed('open');
      const journal = yield* Effect.flatMap(signed, (bearer) => app(origin, bearer));
      const day = dayOf(PersonId.make(ada), '2026-12-10');
      // Nobody can read this one: it stays on its day, and may still become a meal.
      yield* journal.AskEstimate({
        day,
        readingId: 'r-1',
        mealId: 'unread',
        aim: { _tag: 'NewMeal', evidence: { _tag: 'Photo', key: 'ada/unread/0.jpg', note: null, depth: null } },
        eatenAt: Date.parse('2026-12-10T12:00:00.000Z'),
        language: 'fr',
      });
      yield* journal.DaySheet.get(day).pipe(
        Effect.map((sheet) => expect(sheet?.reading).toMatchObject([{ failed: expect.any(String) }])),
        Effect.sandbox,
        Effect.retry({ schedule: Schedule.spaced('200 millis'), times: 100 }),
      );

      const from = yield* Clock.currentTimeMillis;
      const file = `${tmpdir()}/named-${Bun.randomUUIDv7()}.txt`;
      const listing = (at: string, secret: string) =>
        script('list-named-photos.ts', ['--api', at, '--file', file], { GLOUPS_OWNER_SECRET: secret });
      const stranger = yield* listing(origin, 'another secret');
      expect(stranger.code).toBe(1);
      // A month that never catches up, on a server that knows the other one.
      const behind = Bun.serve({
        port: 0,
        fetch: ({ url }) => {
          const { pathname } = new URL(url);
          const last = Str.split(pathname, '/').at(-1);
          if (last === 'people') return Response.json(['ada']);
          if (last === 'months') return Response.json(['2026-02', '2026-01']);
          return Str.includes(pathname, '/2026-02/')
            ? Response.json({ _tag: 'JournalBehind' }, { status: 503 })
            : Response.json(['ada/1.jpg']);
        },
      });
      const partial = yield* listing(`http://127.0.0.1:${behind.port}`, OWNER_SECRET);
      yield* Effect.promise(() => behind.stop(true));
      expect(partial.code).toBe(1);
      const written = yield* Effect.promise(() => Bun.file(file).exists());
      expect(written).toBe(false);

      const whole = yield* listing(origin, OWNER_SECRET);
      expect(whole.code).toBe(0);
      const list = yield* Effect.promise(() => Bun.file(file).text());
      const [readAt, ...keys] = Str.split(list, '\n');
      expect(readAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);
      expect(Date.parse(readAt)).toBeGreaterThanOrEqual(from);
      const before = Arr.map([...peopleRows()['mealPhoto'] ?? [], ...manyDays['mealPhoto'] ?? []], ({ key }) => String(key));
      expect(keys).toEqual([...Arr.sort([...before, 'ada/unread/0.jpg'], Order.String), '']);
    }),
  );

  run('names who asked to be forgotten and what was closed since, so that going back brings none of it back', () =>
    Effect.gen(function* () {
      const open = yield* deployed('open');
      const { headers } = yield* signIn(open, bob);
      const journal = yield* app(open, headers['set-auth-token'] ?? '');
      yield* journal.EraseAccount({ person: PersonId.make(bob) });
      // Ada sends her assistant away, and signs out.
      const bearer = { authorization: `Bearer ${yield* signed}` };
      const sentAway = yield* HttpClientRequest.delete(`${open}/api/me/agents/agent-1`, { headers: bearer }).pipe(
        HttpClient.execute,
        Effect.provide(FetchHttpClient.layer),
      );
      expect(sentAway.status).toBe(204);
      const out = yield* send('POST', `${open}/api/auth/sign-out`, { headers: bearer, json: {} });
      expect(out.status).toBe(200);

      // Nobody writes any more while the list is read and used.
      const origin = yield* deployed('importing');
      const erased = yield* importing('--erased', '--api', origin);
      expect(erased.code).toBe(0);
      expect(erased.out).toContain('1 of 3 people asked the new server to forget them');
      expect(erased.out).toContain("DELETE FROM users WHERE id IN ('bob');");
      expect(erased.out).toContain('4 sign-ins and permissions of assistants ended there');
      expect(erased.out).toContain("DELETE FROM session WHERE id IN ('s-1');");
      for (const [table, id] of [['access_token', 'at-1'], ['refresh_token', 'rt-1'], ['consent', 'g-1']]) {
        expect(erased.out).toContain(`DELETE FROM oauth_${table} WHERE id IN ('${id}');`);
      }
      yield* sql(erased.out);
      const none = yield* importing('--erased', '--api', origin);
      expect(none.out).toContain('Nothing has to be erased in the old database.');

      // What the new server wrote by itself or for anyone since the import does not go unseen.
      const later = yield* importing('--verify', '--api', origin, '--without-photos');
      expect(later.code).toBe(1);
      expect(later.out).toMatch(/Day ada\.2026-12-10 \(.*\) was written to since it was brought in/u);
    }),
  );
});

run('says nothing, in all of this, of what a person said, weighed or ate', () =>
  Effect.sync(() => {
    const everything = Arr.join(said, '\n');
    expect(everything).toContain('Everything is the same.');
    for (const word of PRIVATE) expect(everything).not.toContain(word);
  }),
);
