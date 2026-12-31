import * as Arr from 'effect/Array';
import * as Result from 'effect/Result';

import { accountHistory } from './account-history.ts';
import { bodyHistory } from './body-history.ts';
import { threadHistory, turnHistories } from './coach-history.ts';
import { dayHistories } from './day-history.ts';
import { cookingHistory, favoritesHistory, shoppingHistory } from './kitchen-history.ts';
import { type PersonRows, readPerson, type UnmappedRow } from './PersonRows.ts';
import { strayRows } from './stray-rows.ts';

/**
 * One person as the server before the rebuild kept them, as the events that
 * bring the model to the same place: for each instance, what its `import` takes.
 *
 * Import them in this order: the conversation hears of a turn before it hears
 * what became of the meals it logged. When one row does not fit, nothing is
 * answered but the names of those that do not, since a person half imported
 * cannot be told from a whole one.
 */
export function importEvents(rows: PersonRows) {
  return Result.flatMap(readPerson(rows), (person): Result.Result<readonly PersonHistory[], UnmappedRow[]> => {
    const strays = strayRows(person);
    if (strays.length > 0) return Result.fail(strays);
    const histories = [
      accountHistory(person),
      bodyHistory(person),
      shoppingHistory(person),
      favoritesHistory(person),
      cookingHistory(person),
      threadHistory(person),
      ...turnHistories(person),
      ...dayHistories(person),
    ];
    // Nothing to buy, nothing pinned: that instance has yet to begin.
    return Result.succeed(Arr.filter(histories, ({ events }) => events.length > 0));
  });
}

/** The history of one instance, by the aggregate it is of. */
export type PersonHistory =
  | ReturnType<typeof accountHistory>
  | ReturnType<typeof bodyHistory>
  | ReturnType<typeof shoppingHistory>
  | ReturnType<typeof favoritesHistory>
  | ReturnType<typeof cookingHistory>
  | ReturnType<typeof threadHistory>
  | ReturnType<typeof turnHistories>[number]
  | ReturnType<typeof dayHistories>[number];
