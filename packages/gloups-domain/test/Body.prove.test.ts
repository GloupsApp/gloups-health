import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Str from 'effect/String';

import { Body } from '../src/Body/Body.aggregate.ts';
import { budgetReview, healthNews, isAdult } from '../src/Body/body-rules.ts';
import { brokenRules } from './broken-rules.ts';

/**
 * These branch on more paths than the prover follows, or on what it does not
 * look inside. `Body.story.test.ts` holds them to the same rules at random.
 */
const UNFOLLOWED = ['SaveProfile', 'SyncHealth', 'ReviewBudget'];

it.effect('a body keeps its rules after each of its commands', () =>
  Effect.gen(function* () {
    const broken = yield* brokenRules(Body, {
      source: new URL('../src/Body/Body.aggregate.ts', import.meta.url),
      // They read time zones and index what they are given, which the prover does not follow.
      opaque: [budgetReview, healthNews, isAdult],
    });
    expect(
      Arr.filter(broken, (line) => !Arr.some(UNFOLLOWED, (command) => Str.endsWith(line, ` for ${command}`))),
    ).toEqual([]);
  }),
);
