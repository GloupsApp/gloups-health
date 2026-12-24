import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { Erasure } from '../src/Erasure/Erasure.aggregate.ts';
import { brokenRules } from './broken-rules.ts';

it.effect('an erasure keeps its shape after its command', () =>
  Effect.gen(function* () {
    const broken = yield* brokenRules(Erasure, {
      source: new URL('../src/Erasure/Erasure.aggregate.ts', import.meta.url),
    });
    expect(broken).toEqual([]);
  }),
);
