import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { Account } from '../src/Account/Account.aggregate.ts';
import { normalizeKitchen } from '../src/rules/kitchen.ts';
import { brokenRules } from './broken-rules.ts';

it.effect('an account keeps its rules after each of its commands', () =>
  Effect.gen(function* () {
    const broken = yield* brokenRules(Account, {
      source: new URL('../src/Account/Account.aggregate.ts', import.meta.url),
      // Its loops over the kitchen's lists make more paths than the prover follows, and no rule reads them.
      opaque: [normalizeKitchen],
    });
    expect(broken).toEqual([]);
  }),
);
