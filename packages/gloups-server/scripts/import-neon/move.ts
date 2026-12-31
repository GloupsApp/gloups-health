import { assembleExport } from '@gloups/domain/Export/assemble-export';
import type { PersonHistory } from '@gloups/domain/Import/import-events';
import { Array as Arr, Clock, DateTime, Effect, Option, Schedule, Stream, String as Str } from 'effect';
import type { Outcome } from '../../src/Cutover/histories.ts';
import type { Door } from './door.ts';
import { differences, type Exported, oldExport } from './old-export.ts';
import type { PersonToMove } from './people.ts';

/** The most histories one request brings. A long one is a day of a hundred foods. */
const AT_ONCE = 25;

/** The old tables each instance is made of, to say where to look. */
const MADE_OF: Readonly<Record<PersonHistory['aggregate'], string>> = {
  Account: 'users, subscription',
  Body: 'users, profile, weight_entry, weight_tombstone, activity_day, budget_adjustment',
  ShoppingList: 'users, shopping_item, planned_meal',
  Favorites: 'favorite, meal_item',
  Cooking: 'batch_cook',
  CoachThread: 'coach_message, coach_lever',
  CoachTurn: 'coach_message, meal',
  Day: 'meal, meal_item, meal_photo, correction, portion_fix, hunger_day, fasted_moment, planned_meal, coach_message',
};

interface Brought {
  readonly history: PersonHistory;
  readonly outcome: Outcome;
}

const bring = (door: Door, histories: readonly PersonHistory[], write: boolean) =>
  Effect.forEach(
    Arr.chunksOf(histories, AT_ONCE),
    (chunk) => Effect.map(door.bring({ histories: chunk, write }), (outcomes) => Arr.zip(chunk, outcomes)),
    { concurrency: 1 },
  ).pipe(Effect.map((chunks) => Arr.map(Arr.flatten(chunks), ([history, outcome]): Brought => ({ history, outcome }))));

/** What to wait for, of the histories that are in. */
const receiptsOf = (brought: readonly Brought[], aggregate: PersonHistory['aggregate']) =>
  Arr.flatMap(brought, ({ history, outcome }) =>
    history.aggregate === aggregate && outcome._tag === 'Kept'
      ? [{ id: history.id, stream: outcome.stream, version: outcome.version }]
      : [],
  );

/** A view is built after what it is built from, and one of them can take longer than a read waits. */
const patiently = <A, E, R>(read: Effect.Effect<A, E, R>) =>
  read.pipe(Effect.retry({ schedule: Schedule.spaced('1 second'), times: 10 }), Effect.orDie);

/** Brings one person in. What an earlier run brought is left as it is. */
export const movePerson = Effect.fn('movePerson')(function* (input: {
  readonly door: Door;
  readonly person: PersonToMove;
  readonly histories: readonly PersonHistory[];
}) {
  const { door, histories, person } = input;
  const isDay = ({ aggregate }: PersonHistory) => aggregate === 'Day';
  const first = Arr.filter(histories, (history) => !isDay(history));
  const days = Arr.filter(histories, isDay);
  const before = yield* bring(door, first, true);
  // The conversation must know of a turn when it hears what became of the meal it logged.
  const turns = receiptsOf(before, 'CoachTurn');
  if (turns.length > 0) yield* patiently(door.journal.Conversation.get(person.id, { atLeast: turns }));
  const after = yield* bring(door, days, true);
  return [...before, ...after];
});

function problemOf({ history, outcome }: Brought): string[] {
  const { aggregate, events, id } = history;
  const where = `${aggregate} ${id} (from ${MADE_OF[aggregate]})`;
  switch (outcome._tag) {
    case 'Kept':
      if (outcome.version !== events.length) return [`${where} holds ${outcome.version} events and not ${events.length}`];
      return outcome.now === outcome.version ? [] : [`${where} was written to since it was brought in`];
    case 'Absent':
      return [outcome.now === 0 ? `${where} is not there` : `${where} does not hold what the old database holds now`];
    case 'Future':
      return [`${where} has something dated in the future`];
  }
}

/** What the new server gives this person when they ask for all that is kept of them. */
const newExport = Effect.fn('newExport')(function* (input: {
  readonly door: Door;
  readonly person: PersonToMove;
  readonly brought: readonly Brought[];
}): Effect.fn.Return<Exported> {
  const { door: { journal }, brought, person } = input;
  const days = receiptsOf(brought, 'Day');
  const account = yield* patiently(journal.ExportAccount({}, { atLeast: days }));
  const months = yield* Effect.forEach(
    account.months,
    (month) =>
      patiently(
        journal.ExportMonth(
          { month },
          { atLeast: Arr.filter(days, ({ id }) => Str.startsWith(id, `${person.id}.${month}-`)) },
        ),
      ),
    { concurrency: 2 },
  );
  const exchanges = yield* patiently(
    journal.ExportCoach.entries({}, { atLeast: receiptsOf(brought, 'CoachTurn') }).pipe(Stream.runCollect),
  );
  const createdAt = DateTime.make(String(person.rows.user['createdAt']));
  const { exportedAt: _now, ...file } = assembleExport({
    account,
    months,
    exchanges,
    // The sign-in library's own row says it, and its table is compared apart.
    createdAt: Option.match(createdAt, { onNone: () => 0, onSome: DateTime.toEpochMillis }),
    exportedAt: 0,
  });
  return file;
});

/** Holds the new server's copy of one person against the old rows. Writes nothing, and says what differs. */
export const checkPerson = Effect.fn('checkPerson')(function* (input: {
  readonly door: Door;
  readonly person: PersonToMove;
  readonly histories: readonly PersonHistory[];
}) {
  const { door, histories, person } = input;
  const brought = yield* bring(door, histories, false);
  const now = yield* Clock.currentTimeMillis;
  const file = yield* newExport({ door, person, brought });
  return [
    ...Arr.flatMap(brought, problemOf),
    ...Arr.map(differences({ old: oldExport({ person, now }), now: file }), (part) => `the export of ${person.id} differs in ${part}`),
  ];
});
