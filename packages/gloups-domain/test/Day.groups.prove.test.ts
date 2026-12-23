import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';

import { Day } from '../src/Day/Day.aggregate.ts';
import { groups } from './Day.proofs.ts';

it('every command and every rule of a day is in the proofs, as the day itself has them', () => {
  const { commands, decide, evolve, invariants } = Day.definition;
  const [ofEveryCommand] = groups;
  expect(ofEveryCommand?.definition.commands).toBe(commands);
  const rules = Arr.flatMap(groups, ({ definition }) => Rec.keys(definition.invariants ?? {}));
  expect(new Set(rules)).toEqual(new Set(Rec.keys(invariants ?? {})));
  for (const { definition } of groups) {
    expect(definition.decide).toBe(decide);
    expect(definition.evolve).toBe(evolve);
  }
});
