import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { EraseAccount, ErasureAsked } from './EraseAccount.command.ts';

/** The one thing kept of a person who left: that this id, linked to nothing any more, asked to be forgotten. */
export class Erasure extends Domain.Aggregate('Erasure', {
  id: PersonId,
  state: Schema.Struct({ asked: Schema.Boolean }),
  initial: { asked: false },
  commands: [EraseAccount],
  keyOf: (command) => command.person,
  decide: {
    EraseAccount: Effect.fn(function* ({ asked }, { person }) {
      yield* mustOwn(person, isPersonId);
      return asked ? [] : [ErasureAsked.make({})];
    }),
  },
  evolve: { ErasureAsked: () => ({ asked: true }) },
}) {}
