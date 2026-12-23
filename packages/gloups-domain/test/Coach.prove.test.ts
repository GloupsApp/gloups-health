import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { brokenRules } from './broken-rules.ts';

describe('the coach', () => {
  it.effect('has turns that keep their rules after each of their commands', () =>
    Effect.gen(function* () {
      const source = new URL('../src/Coach/CoachTurn.aggregate.ts', import.meta.url);
      const broken = yield* brokenRules(CoachTurn, { source });
      expect(broken).toEqual([]);
    }),
  );

  it.effect('has threads that keep theirs', () =>
    Effect.gen(function* () {
      const source = new URL('../src/Coach/CoachThread.aggregate.ts', import.meta.url);
      const broken = yield* brokenRules(CoachThread, { source });
      expect(broken).toEqual([]);
    }),
  );
});
