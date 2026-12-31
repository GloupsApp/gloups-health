import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { ErasureAsked } from './EraseAccount.command.ts';
import { Erasure } from './Erasure.aggregate.ts';
import { ForgetPerson } from './ForgetPerson.saga.ts';

/** Someone who asked to be forgotten is. */
export class Forgetting extends Domain.Policy('Forgetting', { from: Erasure, on: [ErasureAsked] }) {}

export const ForgettingLive = Forgetting.toLayer(
  Effect.gen(function* () {
    const forgetting = yield* ForgetPerson;
    return Effect.fn(function* ({ source }) {
      yield* forgetting.start(source, {});
    });
  }),
);
