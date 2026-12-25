import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import { Activity } from 'effect/workflow';

/** A step that could not be done this time. */
class NotDone extends Schema.TaggedError<NotDone, { readonly brand: unique symbol }>()('NotDone', {}) {}

const patience = Schedule.min([Schedule.exponential('1 second'), Schedule.spaced('1 hour')]);

/**
 * A step of a saga that forgets something, tried until it is done. A saga that
 * dies never runs again, and nobody can ask twice for what is out of sight.
 */
export const untilDone = <A, E, R>({
  execute,
  name,
  success,
}: {
  readonly name: string;
  readonly success: Schema.Codec<A, unknown>;
  readonly execute: Effect.Effect<A, E, R>;
}) =>
  Activity.make({
    name,
    success,
    error: NotDone,
    execute: Effect.catchCause(execute, (cause) =>
      Cause.hasInterrupts(cause)
        ? Effect.interrupt
        : Effect.andThen(
            Effect.logError('something could not be forgotten, and will be tried again', cause),
            NotDone.make(),
          ),
    ),
  }).pipe(Activity.retry({ schedule: patience }), Effect.orDie);
