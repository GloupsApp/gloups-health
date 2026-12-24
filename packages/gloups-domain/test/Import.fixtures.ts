import type * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Rec from 'effect/Record';
import * as Result from 'effect/Result';

import { Account } from '../src/Account/Account.aggregate.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { importEvents, type PersonHistory } from '../src/Import/import-events.ts';
import type { PersonRows, Table } from '../src/Import/PersonRows.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import golden from './Import.golden.json' with { type: 'json' };

type Row = Readonly<Record<string, unknown>>;

const tables: Readonly<Record<Table, readonly Row[]>> = golden.rows;

/** The rows of one of them, as whoever reads the old database hands them over. */
export function rowsOf(person: string): PersonRows {
  const theirs = Rec.map(tables, (rows) => Arr.filter(rows, ({ userId }) => userId === person));
  const meals = new Set(Arr.map(theirs.meal, ({ id }) => id));
  const ofTheirs = ({ mealId }: Row) => meals.has(mealId);
  const [user = {}] = Arr.filter(tables.user, ({ id }) => id === person);
  return {
    ...theirs,
    mealItem: Arr.filter(tables.mealItem, ofTheirs),
    mealPhoto: Arr.filter(tables.mealPhoto, ofTheirs),
    user,
  };
}

/** What becomes of them. */
export const historiesOf = (rows: PersonRows) => importEvents(rows).pipe(Effect.fromResult, Effect.orDie);

/** Where an instance is once it is in. */
type Brought = { readonly stream: string; readonly version: number };

/** Brings histories in, each under one name, as the import does. */
export const bring = Effect.fnUntraced(function* (histories: readonly PersonHistory[], commandId: string) {
  const options = { commandId };
  const accounts = yield* Account;
  const bodies = yield* Body;
  const lists = yield* ShoppingList;
  const favorites = yield* Favorites;
  const cooking = yield* Cooking;
  const threads = yield* CoachThread;
  const turns = yield* CoachTurn;
  const days = yield* Day;
  const one = (history: PersonHistory): Effect.Effect<Brought, Domain.UnexpectedVersion | Domain.ImportOutOfOrder> => {
    switch (history.aggregate) {
      case 'Account':
        return accounts.import(history.id, history.events, options);
      case 'Body':
        return bodies.import(history.id, history.events, options);
      case 'ShoppingList':
        return lists.import(history.id, history.events, options);
      case 'Favorites':
        return favorites.import(history.id, history.events, options);
      case 'Cooking':
        return cooking.import(history.id, history.events, options);
      case 'CoachThread':
        return threads.import(history.id, history.events, options);
      case 'CoachTurn':
        return turns.import(history.id, history.events, options);
      case 'Day':
        return days.import(history.id, history.events, options);
    }
  };
  return yield* Effect.forEach(histories, one, { concurrency: 1 });
});

/** The names of the rows that do not fit, when something is changed in one table. */
export function refused(change: (rows: PersonRows) => Partial<PersonRows>): readonly string[] {
  const rows = rowsOf('ada');
  return Result.match(importEvents({ ...rows, ...change(rows) }), {
    onSuccess: () => [],
    onFailure: (unmapped) => Arr.map(unmapped, ({ id, table }) => `${table} ${id}`),
  });
}

/** The rows of a table, one of them with something else in some columns. */
export const changed = ({ rows, id, ...columns }: Row & { readonly rows: readonly Row[]; readonly id: string }) =>
  Arr.map(rows, (row) => (row['id'] === id ? { ...row, ...columns } : row));
