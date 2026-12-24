import { importEvents, type PersonHistory } from '@gloups/domain/Import/import-events';
import { type PersonRows, TABLES, type UnmappedRow } from '@gloups/domain/Import/PersonRows';
import { PersonId } from '@gloups/domain/Person.id';
import { Array as Arr, Order, Record as Rec, type Result, Struct } from 'effect';
import type { RawRow, Source } from './source.ts';

export interface PersonToMove {
  readonly id: PersonId;
  /** Nobody can sign in to an account without one, and the new accounts all have one. */
  readonly email: string | null;
  readonly rows: PersonRows;
  /** Their ways in, which their export names, the oldest first: PostgreSQL promises no order. */
  readonly signIn: readonly RawRow[];
  /** What the journal is told of them, or the rows that stop it. */
  readonly histories: Result.Result<readonly PersonHistory[], readonly UnmappedRow[]>;
}

const text = (value: unknown) => (typeof value === 'string' ? value : null);

/** Everyone the old server knows, each with every row that is theirs. */
export function peopleOf({ rows }: Source): readonly PersonToMove[] {
  const { mealItem, mealPhoto, user, ...others } = Struct.pick(rows, Rec.keys(TABLES));
  const ownerOf = new Map(Arr.map(others.meal, ({ id, userId }) => [id, userId] as const));
  const by = (table: readonly RawRow[], owner: (row: RawRow) => unknown) =>
    Arr.groupBy(table, (row) => String(owner(row)));
  const byUser = Rec.map(others, (table) => by(table, ({ userId }) => userId));
  const byMeal = {
    mealItem: by(mealItem, ({ mealId }) => ownerOf.get(mealId)),
    mealPhoto: by(mealPhoto, ({ mealId }) => ownerOf.get(mealId)),
  };
  const oldestFirst = Order.mapInput(Order.String, ({ createdAt }: RawRow) => String(createdAt));
  const ways = by(Arr.sort(rows.account, oldestFirst), ({ userId }) => userId);

  return Arr.map(user, (row) => {
    const id = PersonId.make(String(row['id']));
    const theirs: PersonRows = {
      user: row,
      ...Rec.map({ ...byUser, ...byMeal }, (table) => table[id] ?? []),
    };
    return {
      id,
      email: text(row['email']),
      rows: theirs,
      signIn: ways[id] ?? [],
      histories: importEvents(theirs),
    };
  });
}
