import { Effect, Layer } from 'effect';
import { Planning } from '../../planning/application/planning';
import { Objective } from '../../progress/application/objective';
import { DayNeighbours } from '../application/day-neighbours';

export const dayNeighboursLayer = Layer.effect(
  DayNeighbours,
  Effect.gen(function* () {
    const objective = yield* Objective;
    const planning = yield* Planning;
    return DayNeighbours.of({
      review: (userId, now) => objective.review(userId, now),
      pendingAdjustment: (userId) => objective.pending(userId),
      planned: (userId, date) => planning.list(userId, date, date),
    });
  }),
);
