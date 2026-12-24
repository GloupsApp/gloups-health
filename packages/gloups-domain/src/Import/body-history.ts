import * as Arr from 'effect/Array';

import { ReviewAcknowledged } from '../Body/AcknowledgeReview.command.ts';
import type { Body } from '../Body/Body.aggregate.ts';
import { WeighInDeleted } from '../Body/DeleteWeighIn.command.ts';
import { BudgetReviewed } from '../Body/ReviewBudget.command.ts';
import { ProfileSaved } from '../Body/SaveProfile.command.ts';
import { HealthSynced } from '../Body/SyncHealth.command.ts';
import { ReviewUndone } from '../Body/UndoReview.command.ts';
import { WeighedIn } from '../Body/WeighIn.command.ts';
import type { PersonId } from '../Person.id.ts';
import { adjustAt } from '../rules/body.ts';
import type { Person } from './PersonRows.ts';
import { type History, inTime } from './told.ts';

/** What the reviews said, when they were read, and which were undone. */
function reviewsOf({ budgetAdjustment, user }: Person) {
  const { budgetAdjustKcal, createdAt: start, reviewAfter } = user;
  // Nobody was ever reviewed without a next time: `strayRows` refuses it.
  if (reviewAfter === null) return [];

  const moves = Arr.map(budgetAdjustment, ({ createdAt: at, ...review }) => ({ ...review, at }));
  const reviewed = (at: number, verdict: BudgetReviewed['verdict']) => ({
    event: BudgetReviewed.make({ reviewAfter, verdict, adjustKcal: adjustAt(moves, at, budgetAdjustKcal) }),
    at,
  });
  const seen = Arr.flatMap(moves, ({ acknowledgedAt, undoneAt }) =>
    // Undoing a review is reading it too.
    acknowledgedAt === null || acknowledgedAt === undoneAt ? [] : [acknowledgedAt],
  );
  return [
    // Most looks at a fortnight say nothing, and leave only when to look again.
    reviewed(start, null),
    ...Arr.map(moves, ({ acknowledgedAt: _seen, at, id: _id, undoneAt: _undone, userId: _user, ...verdict }) =>
      reviewed(at, verdict),
    ),
    // One tap reads every review there is.
    ...Arr.map(Arr.dedupe(seen), (at) => ({ event: ReviewAcknowledged.make({}), at })),
    ...Arr.flatMap(moves, ({ at: reviewedAt, deltaKcal, undoneAt }) =>
      undoneAt === null ? [] : [{ event: ReviewUndone.make({ reviewedAt, deltaKcal }), at: undoneAt }],
    ),
  ];
}

/**
 * Everything but the reviews is dated by the account's creation: the journey
 * starts at the first of these events, and a reading carries its own instant.
 */
export function bodyHistory(person: Person): History<'Body', typeof Body, PersonId> {
  const { activityDay, profile, user, weightEntry, weightTombstone } = person;
  const { createdAt: at, id } = user;
  const readings = (source: 'health' | 'manual') =>
    Arr.flatMap(weightEntry, (one) => (one.source === source ? [{ at: one.measuredAt, kg: one.kg }] : []));
  return {
    aggregate: 'Body',
    id,
    events: inTime([
      // Said even when it holds nothing, so that the journey starts with the account whoever it is.
      {
        event: HealthSynced.make({
          activity: Arr.map(activityDay, ({ activeKcal, date, steps }) => ({ date, activeKcal, steps })),
          weights: readings('health'),
        }),
        at,
      },
      // Before the typed ones: a reading typed again at an instant that was deleted stays.
      ...Arr.map(weightTombstone, ({ measuredAt }) => ({ event: WeighInDeleted.make({ at: measuredAt }), at })),
      ...Arr.map(readings('manual'), (reading) => ({ event: WeighedIn.make(reading), at })),
      ...Arr.map(profile, ({ skippedMoments, updatedAt: _saved, userId: _user, ...said }) => ({
        event: ProfileSaved.make({ profile: { ...said, skippedMoments: skippedMoments ?? [] } }),
        at,
      })),
      ...reviewsOf(person),
    ]),
  };
}
