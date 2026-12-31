import { expect, inject, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Rec from 'effect/Record';

import { isDayId } from '../src/Day/Day.id.ts';
import { photosFor, stillMade, unreadOf } from '../src/Day/Day.state.ts';
import { rescaledLine, resizedLine, swappedLine } from '../src/Day/figures.ts';
import { arePhotosOf, isStill, lineAfter, linesOf, saidOf, titleOf } from '../src/Day/Meal.ts';
import { photosOf, sourceOf } from '../src/Day/Reading.ts';
import { personOf } from '../src/owned.ts';
import { declared } from '../src/rules/meal.ts';
import { brokenRules } from './broken-rules.ts';
import { dayProofs } from './Day.proofs.ts';

/** Which of them this process proves: `vitest.verify.config.ts` gives each a process of its own. */
const proof = inject('proof');

it.effect(`a day keeps its rules after ${proof}`, () =>
  Effect.gen(function* () {
    const aggregate = yield* Effect.fromOption(Rec.get(dayProofs, proof));
    const broken = yield* brokenRules(aggregate, {
      source: new URL('./Day.proofs.ts', import.meta.url),
      // Dates, figures and texts, which tests of their own cover: no rule reads what they answer.
      // `isNamed` and `namedLines` stay read: that a split leaves a line behind rests on them.
      opaque: [
        isDayId,
        personOf,
        declared,
        rescaledLine,
        resizedLine,
        swappedLine,
        linesOf,
        lineAfter,
        titleOf,
        saidOf,
        arePhotosOf,
        isStill,
        photosOf,
        photosFor,
        sourceOf,
        unreadOf,
        stillMade,
      ],
    });
    expect(broken).toEqual([]);
  }),
);
