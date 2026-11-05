import { Layer } from 'effect';
import type { Planning } from '../../planning/application/planning';
import type { Objective } from '../../progress/application/objective';
import { DayNeighbours } from '../application/day-neighbours';

export function dayNeighboursLayer(objective: Objective['Service'], planning: Planning['Service']) {
  return Layer.succeed(
    DayNeighbours,
    DayNeighbours.of({
      review: (userId, now) => objective.review(userId, now),
      pendingAdjustment: (userId) => objective.pending(userId),
      planned: (userId, date) => planning.list(userId, date, date),
    }),
  );
}
