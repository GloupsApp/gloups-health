import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Instant } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

export class ReviewUndone extends Domain.Event('ReviewUndone', {
  /** Which review, by when it was given. */
  reviewedAt: Instant,
  /** What it had moved the calories by, now taken back. */
  deltaKcal: Schema.Int,
}) {}

/** No review has moved the calories, or each that did was undone. */
export class NothingToUndo extends Domain.Rejection('NothingToUndo', {}, { httpApiStatus: 404 }) {}

/** Puts the calories back as they were before the latest move: the person disagreed, and that is allowed. */
export class UndoReview extends Domain.Command('UndoReview', {
  middleware: [Session, Throttle],
  input: { person: PersonId },
  events: [ReviewUndone],
  rejects: [NotYours, NothingToUndo],
}) {}
