import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { Lever } from '../rules/lever.ts';
import { TurnOpened } from './AskCoach.command.ts';
import { ClearThread, ThreadCleared } from './ClearThread.command.ts';
import { EndTurn, TurnEnded } from './EndTurn.command.ts';
import { LeverSet } from './SetLever.command.ts';
import { StrikeTurns, TurnsStruck } from './StrikeTurns.command.ts';
import { TurnId } from './Turn.id.ts';

/** One person's conversation with the coach: which turns it is made of, and the habit of the week. */
export class CoachThread extends Domain.Aggregate('CoachThread', {
  id: PersonId,
  state: Schema.Struct({
    /** Latest first: an erasure and a clean slate find them here. */
    turns: Schema.Array(TurnId),
    /** Cleared, and not known to be deleted yet: an erasure looks for them too. */
    forgetting: Schema.Array(TurnId),
    /** The one being answered. */
    open: Schema.NullOr(TurnId),
    /** The latest, this week's or an older one. */
    lever: Schema.NullOr(Lever),
  }),
  initial: { turns: [], forgetting: [], open: null, lever: null },
  commands: [EndTurn, ClearThread, StrikeTurns],
  events: [TurnOpened, LeverSet],
  keyOf: (command) => command.person,
  decide: {
    EndTurn: ({ open }, { turn }) => (open === turn ? [TurnEnded.make({ turn })] : []),
    ClearThread: Effect.fn(function* ({ turns }, { person }) {
      yield* mustOwn(person, isPersonId);
      return Arr.isReadonlyArrayNonEmpty(turns) ? [ThreadCleared.make({ turns })] : [];
    }),
    StrikeTurns: ({ forgetting }, { turns }) => {
      const struck = Arr.filter(forgetting, (turn) => Arr.contains(turns, turn));
      return struck.length === 0 ? [] : [TurnsStruck.make({ turns: struck })];
    },
  },
  evolve: {
    TurnOpened: (thread, { turn }) => ({ ...thread, turns: [turn, ...thread.turns], open: turn }),
    TurnEnded: (thread) => ({ ...thread, open: null }),
    LeverSet: (thread, { lever }) => ({ ...thread, lever }),
    ThreadCleared: (thread, { turns }) => ({
      ...thread,
      turns: [],
      forgetting: [...turns, ...thread.forgetting],
      open: null,
    }),
    TurnsStruck: (thread, { turns }) => ({
      ...thread,
      forgetting: Arr.filter(thread.forgetting, (turn) => !Arr.contains(turns, turn)),
    }),
  },
}) {}
