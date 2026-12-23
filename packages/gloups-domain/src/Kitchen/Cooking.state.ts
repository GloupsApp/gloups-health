import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Schema from 'effect/Schema';

import { CURRENT_MS, DRAFT_MS } from '../rules/batch.ts';
import { dayWindow } from '../rules/calendar.ts';
import type { KitchenRunStarted } from './AskKitchen.command.ts';
import type { BatchCalledOff } from './CallOffBatch.command.ts';
import type { BatchConfirmed } from './ConfirmBatch.command.ts';
import { CookingSession, DraftSession } from './CookingSession.ts';
import type { BatchDrafted } from './DraftBatch.command.ts';

/**
 * The sessions of a person, one proposed and one said yes to. The aggregate
 * decides on it and `CookingSheet` shows it. Neither leaves with time: a
 * screen reads them with `draftAt` and `currentAt`, which say what still counts.
 */
export const CookingState = Schema.Struct({
  draft: Schema.NullOr(DraftSession),
  current: Schema.NullOr(CookingSession),
  /** Every run there was, which an erasure needs to find them. */
  runs: Schema.Array(Schema.String),
});
export type CookingState = typeof CookingState.Type;

export const nothingCooking: CookingState = { draft: null, current: null, runs: [] };

interface Read {
  readonly cooking: CookingState;
  readonly now: number;
}

/** The proposal still waiting for an answer, for two hours after it was last written. */
export function draftAt({ cooking: { draft }, now }: Read): DraftSession | null {
  return draft !== null && draft.draftedAt >= now - DRAFT_MS ? draft : null;
}

/** The session being cooked or eaten through, for the week after it is cooked. */
export function currentAt({ cooking: { current }, now }: Read): CookingSession | null {
  return current !== null && dayWindow(current.cookDate, 'UTC').start >= now - CURRENT_MS ? current : null;
}

/** One fold for the aggregate and its view. */
export const foldCooking = {
  KitchenRunStarted: (cooking: CookingState, { run }: KitchenRunStarted): CookingState => ({
    ...cooking,
    runs: Arr.contains(cooking.runs, run) ? cooking.runs : [...cooking.runs, run],
  }),
  BatchDrafted: (
    cooking: CookingState,
    { batch }: BatchDrafted,
    { at }: { readonly at: DateTime.Utc },
  ): CookingState => ({ ...cooking, draft: { ...batch, draftedAt: DateTime.toEpochMillis(at) } }),
  // The proposals before it are answered too.
  BatchConfirmed: (cooking: CookingState, { batch }: BatchConfirmed): CookingState => ({
    ...cooking,
    draft: null,
    current: batch,
  }),
  BatchCalledOff: (cooking: CookingState, { batchId }: BatchCalledOff): CookingState => ({
    ...cooking,
    draft: cooking.draft?.id === batchId ? null : cooking.draft,
    current: cooking.current?.id === batchId ? null : cooking.current,
  }),
};
