import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { CoachMeal } from '../Ai/CoachActions.ts';
import { CoachPlate } from '../Ai/CoachVoice.ts';
import { AiCode } from '../Ai/Failure.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { DayId } from '../Day/Day.id.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView, personOf } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { Instant } from '../rules/calendar.ts';
import { Lever } from '../rules/lever.ts';
import { totalsOf } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { isOfCoach, plateMealId, TurnId } from './Turn.id.ts';

/** What the screen shows. Older turns stay in the thread. */
const SHOWN_TURNS = 25;

const ThreadMeal = Schema.Struct({
  ...CoachMeal.fields,
  /** Set on an addition taken back out of the journal since. */
  undone: Schema.Boolean,
});

const ThreadTurn = Schema.Struct({
  id: TurnId,
  askedAt: Instant,
  question: Schema.String,
  /** `open` while the coach answers: `CoachTurnSheet` shows it being written. */
  status: Schema.Literals(['open', 'answered', 'failed', 'cancelled']),
  /** The answer once the turn is over: what was written of it when cancelled, nothing when it failed. */
  text: Schema.String,
  /** Why no answer came. */
  code: Schema.NullOr(AiCode),
  meals: Schema.Array(ThreadMeal),
  plate: Schema.NullOr(
    Schema.Struct({
      ...CoachPlate.fields,
      /** The meal it became, or is being read as: null while it can be noted. */
      mealId: Schema.NullOr(Schema.String),
      /** The day it was last noted for: `NotePlate` is told of it. */
      day: Schema.NullOr(DayId),
    }),
  ),
});
export type ThreadTurn = typeof ThreadTurn.Type;

const ConversationState = Schema.Struct({
  /** Latest first. */
  turns: Schema.Array(ThreadTurn),
  /** The latest, this week's or an older one the screen shows as past. */
  lever: Schema.NullOr(Lever),
});
export type ConversationState = typeof ConversationState.Type;

const latestAsked = Order.mapInput(Order.flip(Order.Number), (turn: ThreadTurn) => turn.askedAt);

function onTurns(thread: ConversationState, change: (turn: ThreadTurn) => ThreadTurn): ConversationState {
  return { ...thread, turns: Arr.map(thread.turns, change) };
}

function onTurn(
  thread: ConversationState,
  { source }: { readonly source: { readonly id: string } },
  change: (turn: ThreadTurn) => ThreadTurn,
): ConversationState {
  return onTurns(thread, (turn) => (turn.id === source.id ? change(turn) : turn));
}

/** Marks what the coach added as taken back, or as there again. */
function marked(turn: ThreadTurn, input: { readonly mealId: string; readonly undone: boolean }): ThreadTurn {
  const { mealId, undone } = input;
  return {
    ...turn,
    meals: Arr.map(turn.meals, (meal) =>
      meal.id === mealId && meal.action === 'logged' ? { ...meal, undone } : meal,
    ),
  };
}

function plateFreed(turn: ThreadTurn, mealId: string): ThreadTurn {
  return turn.plate?.mealId === mealId ? { ...turn, plate: { ...turn.plate, mealId: null } } : turn;
}

/**
 * The conversation as its owner reads it, and as the coach reads it back.
 *
 * It lives as long as the account and a view keeps every input it is given: of
 * a turn it takes no word as it is written, and of the days only what became of
 * the meals the coach logged.
 */
export class Conversation extends Domain.View('Conversation', {
  from: [CoachTurn, CoachThread, Day],
  key: PersonId,
  keyOf: {
    CoachTurn: ({ source }) => personOf(source.id),
    CoachThread: ({ source }) => source.id,
    MealLogged: ({ event, source }) => (isOfCoach(event.meal.id) ? personOf(source.id) : undefined),
    MealRemoved: ({ source }) => personOf(source.id),
    EstimateFailed: ({ event, source }) => (isOfCoach(event.readingId) ? personOf(source.id) : undefined),
  },
  middleware: [Session],
  rejects: [NotYours],
  state: ConversationState,
  initial: { turns: [], lever: null },
  evolve: {
    CoachAsked: (thread, { message }, { at, source }) => {
      const turn: ThreadTurn = {
        id: source.id,
        askedAt: DateTime.toEpochMillis(at),
        question: message,
        status: 'open',
        text: '',
        code: null,
        meals: [],
        plate: null,
      };
      return { ...thread, turns: Arr.take(Arr.sort([turn, ...thread.turns], latestAsked), SHOWN_TURNS) };
    },
    MealTouched: (thread, { meal }, recorded) =>
      onTurn(thread, recorded, (turn) => ({ ...turn, meals: [...turn.meals, { ...meal, undone: false }] })),
    TurnAnswered: (thread, { plate, text }, recorded) =>
      onTurn(thread, recorded, (turn) => ({
        ...turn,
        status: 'answered',
        text,
        plate: plate === null ? null : { ...plate, mealId: null, day: null },
      })),
    TurnFailed: (thread, { code }, recorded) => onTurn(thread, recorded, (turn) => ({ ...turn, status: 'failed', code })),
    TurnCancelled: (thread, { text }, recorded) =>
      onTurn(thread, recorded, (turn) => ({ ...turn, status: 'cancelled', text })),
    PlateNoted: (thread, { day, mealId }, recorded) =>
      onTurn(thread, recorded, (turn) =>
        turn.plate === null ? turn : { ...turn, plate: { ...turn.plate, mealId, day } },
      ),
    LeverSet: (thread, { lever }) => ({ ...thread, lever }),
    ThreadCleared: (thread) => ({ ...thread, turns: [] }),
    // The coach's own gestures are told by the turn. A plate is noted later, by the day.
    MealLogged: (thread, { meal }) =>
      onTurns(thread, (turn) => {
        const { id, title } = meal;
        const there = marked(turn, { mealId: id, undone: false });
        if (there.plate === null || plateMealId(turn.id) !== id) return there;
        const plate = { ...there.plate, mealId: id };
        if (Arr.some(there.meals, (one) => one.id === id)) return { ...there, plate };
        const noted = { id, title, totalKcal: totalsOf(meal).totalKcal, action: 'logged', undone: false } as const;
        return { ...there, plate, meals: [...there.meals, noted] };
      }),
    MealRemoved: (thread, { mealId }) =>
      onTurns(thread, (turn) => plateFreed(marked(turn, { mealId, undone: true }), mealId)),
    EstimateFailed: (thread, { readingId }) =>
      onTurns(thread, (turn) => {
        const mealId = plateMealId(turn.id);
        return Str.startsWith(readingId, `${mealId}_`) ? plateFreed(turn, mealId) : turn;
      }),
  },
  // Nothing listens to it: an event passed on would be kept with the whole conversation.
  events: [],
}) {}

export const ConversationLive = Conversation.toLayer(ownedView(isPersonId));
