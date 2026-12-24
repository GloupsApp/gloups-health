import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Struct from 'effect/Struct';

import { CoachAsked, TurnOpened } from '../Coach/AskCoach.command.ts';
import type { CoachThread } from '../Coach/CoachThread.aggregate.ts';
import type { CoachTurn } from '../Coach/CoachTurn.aggregate.ts';
import { TurnEnded } from '../Coach/EndTurn.command.ts';
import { TurnFailed } from '../Coach/FailTurn.command.ts';
import { TurnAnswered } from '../Coach/FinishTurn.command.ts';
import { MealTouched } from '../Coach/KeepCoachGesture.command.ts';
import { PlateNoted } from '../Coach/NotePlate.command.ts';
import { LeverSet } from '../Coach/SetLever.command.ts';
import { type TurnId, turnOf } from '../Coach/Turn.id.ts';
import type { PersonId } from '../Person.id.ts';
import { dayAt } from './meals.ts';
import type { Person } from './PersonRows.ts';
import { type History, inTime, LANGUAGE } from './told.ts';

type Message = Person['coachMessage'][number];

interface Exchange {
  readonly asked: Message;
  /** Null when no answer was kept. */
  answered: Message | null;
}

const byWriting = Order.mapInput(Order.Number, ({ sequence }: Message) => sequence);

/** The messages by turn, a question and its answer, and the answers to nothing. */
export function exchangesOf({ coachMessage }: Pick<Person, 'coachMessage'>): {
  readonly exchanges: ReadonlyArray<Readonly<Exchange>>;
  readonly strays: readonly Message[];
} {
  const exchanges: Exchange[] = [];
  const strays: Message[] = [];
  for (const message of Arr.sort(coachMessage, byWriting)) {
    if (message.role === 'user') {
      exchanges.push({ asked: message, answered: null });
      continue;
    }
    // Two phones that ask at once write their questions first.
    const waiting = Arr.findLast(exchanges, ({ answered }) => answered === null);
    if (Option.isNone(waiting)) strays.push(message);
    else waiting.value.answered = message;
  }
  return { exchanges, strays };
}

/** The turn is named after its question. */
export const turnIn =
  ({ user }: Pick<Person, 'user'>) =>
  ({ asked }: Pick<Exchange, 'asked'>): TurnId =>
    turnOf(user.id, asked.id);

/** An answer comes after its question, whatever the two clocks that dated them said. */
const answeredAt = ({ answered, asked }: Readonly<Exchange>) => Math.max(asked.createdAt, answered?.createdAt ?? 0);

export function threadHistory(person: Person): History<'CoachThread', typeof CoachThread, PersonId> {
  const turnOfExchange = turnIn(person);
  return {
    aggregate: 'CoachThread',
    id: person.user.id,
    events: inTime([
      ...Arr.flatMap(exchangesOf(person).exchanges, (exchange) => {
        const turn = turnOfExchange(exchange);
        return [
          { event: TurnOpened.make({ turn }), at: exchange.asked.createdAt },
          { event: TurnEnded.make({ turn }), at: answeredAt(exchange) },
        ];
      }),
      ...Arr.map(person.coachLever, ({ createdAt: at, kind, target, title, weekOf }) => ({
        event: LeverSet.make({ lever: { weekOf, title, kind, target } }),
        at,
      })),
    ]),
  };
}

export function turnHistories(person: Person): ReadonlyArray<History<'CoachTurn', typeof CoachTurn, TurnId>> {
  const dayOfInstant = dayAt(person);
  const meals = new Map(Arr.map(person.meal, (meal) => [meal.id, meal] as const));

  const endOf = (exchange: Readonly<Exchange>) => {
    const { answered } = exchange;
    const at = answeredAt(exchange);
    if (answered === null) return [{ event: TurnFailed.make({ code: 'ai_failed', unspent: [] }), at }];

    const { content: text, meals: touched, plate } = answered;
    const noted = plate?.mealId === undefined ? undefined : meals.get(plate.mealId);
    return [
      ...Arr.map(touched ?? [], (meal, place) => ({
        event: MealTouched.make({ callId: `import.${place}`, meal }),
        at,
      })),
      {
        event: TurnAnswered.make({
          text,
          lever: null,
          plate: plate === null ? null : Struct.omit(plate, ['mealId']),
          unspent: [],
        }),
        at,
      },
      // Taken back since, it can be noted again.
      ...(noted === undefined
        ? []
        : [
            {
              event: PlateNoted.make({ mealId: noted.id, day: dayOfInstant(noted.eatenAt) }),
              at: Math.max(at, noted.createdAt),
            },
          ]),
    ];
  };

  return Arr.map(exchangesOf(person).exchanges, (exchange) => ({
    aggregate: 'CoachTurn',
    id: turnIn(person)(exchange),
    events: inTime([
      {
        event: CoachAsked.make({ message: exchange.asked.content, language: LANGUAGE }),
        at: exchange.asked.createdAt,
      },
      ...endOf(exchange),
    ]),
  }));
}
