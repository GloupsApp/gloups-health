import type { Batch, BatchAnswer, BatchRequest, BatchSlot } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { BatchId, BatchLine } from '../domain/batch';

export interface NewDraft extends BatchRequest {
  readonly minutes: number;
  readonly plan: BatchAnswer;
  readonly boxes: Batch['boxes'];
}

/** Where batch sessions are kept. Run every change inside `withPlanLock`. */
export class BatchSessions extends Context.Service<
  BatchSessions,
  {
    /** A proposal not yet said yes to, with the slots it was asked for. */
    findDraft(
      userId: UserId,
      id: BatchId,
    ): Effect.Effect<{ readonly batch: Batch; readonly slots: BatchSlot[] } | undefined>;
    latestDraft(userId: UserId, since: Date): Effect.Effect<Batch | null>;
    latestConfirmed(userId: UserId, since: Date): Effect.Effect<Batch | null>;
    /** A new proposal replaces the ones before it. */
    replaceDrafts(userId: UserId, draft: NewDraft): Effect.Effect<Batch>;
    /** Answers the proposal, or undefined when it is gone or already said yes to. */
    updateDraft(
      userId: UserId,
      id: BatchId,
      plan: BatchAnswer,
      boxes: Batch['boxes'],
    ): Effect.Effect<Batch | undefined>;
    /** Holds the session until the transaction ends. */
    lock(userId: UserId, id: BatchId): Effect.Effect<Batch | undefined>;
    /** The same hold without reading the plan, so a session it cannot read can still go. */
    hold(userId: UserId, id: BatchId): Effect.Effect<boolean>;
    /** Every box takes its slot in the week, replacing whatever was planned there. */
    /** The boxes' lids are written in the person's language. */
    placeBoxes(userId: UserId, batch: Batch, language: Language): Effect.Effect<void>;
    addLines(userId: UserId, id: BatchId, lines: readonly BatchLine[]): Effect.Effect<void>;
    joinLines(userId: UserId, id: BatchId, lines: readonly BatchLine[]): Effect.Effect<void>;
    /** Marks the session confirmed: the other proposals are answered by it. */
    confirm(userId: UserId, id: BatchId): Effect.Effect<void>;
    /** The boxes not yet eaten leave the week with the session; the shopping stays. */
    remove(userId: UserId, id: BatchId): Effect.Effect<void>;
  }
>()('@gloups/server/planning/application/batch-sessions/BatchSessions') {}
