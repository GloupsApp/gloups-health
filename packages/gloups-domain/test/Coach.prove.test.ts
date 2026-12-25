import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { AskingCoach } from '../src/Coach/AskingCoach.decision.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { ReservingCoachAnalysis } from '../src/Coach/ReservingCoachAnalysis.decision.ts';
import { SettingLever } from '../src/Coach/SettingLever.decision.ts';
import { quotaWeek } from '../src/rules/quota.ts';
import { brokenByDecision, brokenRules } from './broken-rules.ts';

describe('the coach', () => {
  it.effect.each([CoachTurn, CoachThread])('keeps the rules of a $aggregateName after each of its commands', (aggregate) =>
    Effect.gen(function* () {
      const source = new URL(`../src/Coach/${aggregate.aggregateName}.aggregate.ts`, import.meta.url);
      const broken = yield* brokenRules(aggregate, { source });
      expect(broken).toEqual([]);
    }),
  );

  // `Gloups.decisions.verify.test.ts` searches the two others, which have more paths than the prover follows.
  it.effect.each([
    { name: 'AskingCoach', decision: AskingCoach },
    { name: 'ReservingCoachAnalysis', decision: ReservingCoachAnalysis },
    { name: 'SettingLever', decision: SettingLever },
  ])('keeps the rules of all that $name reads', ({ decision, name }) =>
    Effect.gen(function* () {
      const source = new URL(`../src/Coach/${name}.decision.ts`, import.meta.url);
      // It reads a date, which the prover has no model for, and no rule is about the week it answers.
      const broken = yield* brokenByDecision(decision, { source, opaque: [quotaWeek] });
      expect(broken).toEqual([]);
    }),
  );
});
