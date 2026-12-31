import { expect } from 'bun:test';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import * as Alchemy from 'alchemy';
import { Effect, Fiber } from 'effect';
import { openLocalStorage } from '../local-storage.ts';

const { test } = Test.make({ providers: Cloudflare.providers(), state: Alchemy.inMemoryState(), dev: true });

const opened = (name: string) =>
  Effect.acquireRelease(Effect.promise(() => openLocalStorage(name)), ({ dispose }) => Effect.promise(dispose));

test(
  'a local database still answers while the one opened before it stops',
  Effect.gen(function* () {
    const { dispose } = yield* opened('steady-first');
    const { env } = yield* opened('steady-second');
    const ask = Effect.promise(() => env.D1.fetch('http://d1/query', { method: 'POST', body: '{"sql":"SELECT 1"}' }));
    const statuses = new Set<number>();
    const stopping = yield* Effect.forkChild(Effect.promise(dispose));
    while (stopping.pollUnsafe() === undefined) {
      const { status } = yield* ask;
      statuses.add(status);
    }
    yield* Fiber.join(stopping);
    expect([...statuses]).toEqual([200]);
  }).pipe(Effect.scoped),
  { timeout: 60_000 },
);
