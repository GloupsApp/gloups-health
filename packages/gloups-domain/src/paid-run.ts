import * as Effect from 'effect/Effect';
import { identity } from 'effect/Function';
import * as Schedule from 'effect/Schedule';

/** A run that dies is delivered again without end, and the model is paid each time. */
export const MAX_RUNS = 2;

/**
 * Ends the call to the model once nobody waits for it: what it was asked for is
 * gone, its deadline passed, or another run began. A model that thinks in
 * silence writes nothing that could be refused, so `isOpen` is looked at too.
 */
export const whileOpen =
  <E, R>(isOpen: Effect.Effect<boolean, E, R>) =>
  <A, E2, R2>(work: Effect.Effect<A, E2, R2>): Effect.Effect<void, E | E2, R | R2> =>
    work.pipe(
      Effect.raceFirst(Effect.repeat(isOpen, { while: identity<boolean>, schedule: Schedule.spaced('1 second') })),
      Effect.asVoid,
    );
