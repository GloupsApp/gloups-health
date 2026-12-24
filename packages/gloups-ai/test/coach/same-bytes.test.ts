import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect } from 'effect';

import { scoped } from '../engine/engine.ts';
import { goldenRequests, languagesOf } from '../golden/golden.ts';
import { replyTo } from '../provider-stub.ts';
import { answered, coachCases } from './coach.ts';
import { requestOf } from './request.ts';

describe('the requests of today for the coach, byte for byte', () => {
  it('covers a newcomer, the tools, what they refuse and every reason to give no date', () => {
    expect(coachCases).toHaveLength(9);
  });

  for (const golden of coachCases) {
    for (const language of languagesOf(golden)) {
      const id = `${golden.name}.${language}` as const;
      it(id, () =>
        Effect.gen(function* () {
          const expected = yield* goldenRequests(id);
          const request = yield* requestOf(golden.input);
          const { bodies, spent } = yield* answered({
            replies: Arr.map(golden.answers, replyTo),
            results: Arr.flatMap(golden.answers, (one) => ('result' in one && one.result !== undefined ? [one.result] : [])),
            request: { ...request, language },
          });
          expect(bodies).toEqual([...expected]);
          expect(spent).toMatchObject([{ person: request.person, purpose: 'coach' }]);
        }).pipe(Effect.orDie, scoped));
    }
  }
});
