import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Schema from 'effect/Schema';
import * as Command from 'effect/ui/Command';
import * as Query from 'effect/ui/Query';

import { NotKept, Outbox, OutboxState } from './Outbox.ts';
import { Draft } from './Write.ts';

/** What waits on this phone, for the `shown…` functions and the banner. */
export class Waiting extends Query.StreamService<Waiting>()('gloups/Waiting', { success: OutboxState }) {}

export const WaitingLive = Waiting.toLayer(Effect.map(Outbox, ({ changes }) => () => changes));

/** What waits, oldest first: nothing before it is read. */
export const entriesOf = (waiting: AsyncResult.AsyncResult<OutboxState, unknown>): OutboxState['entries'] =>
  waiting.pipe(
    AsyncResult.value,
    Option.match({ onNone: () => [], onSome: ({ entries }) => entries }),
  );

/**
 * Keeps the writes of one gesture, in order. They show from `Waiting` at once: a
 * screen has nothing to do with the success. Once it runs, all of them are kept
 * even if the screen closes. One still queued goes with its screen, so a sheet
 * that closes as it saves leaves this to the component that opened it.
 */
export class Keep extends Command.Service<Keep>()('gloups/Keep', {
  args: {
    drafts: Schema.Array(Draft),
    /** What the first goes by, for whoever looks for it in `Waiting`. */
    commandId: Schema.optionalKey(Schema.String),
  },
  success: Schema.Void,
  error: NotKept,
}) {}

export const KeepLive = Keep.toLayer(
  Effect.gen(function* () {
    const { add } = yield* Outbox;
    const scope = yield* Effect.scope;
    return ({ commandId, drafts }) =>
      Effect.forEach(drafts, (draft, at) => add(draft, at === 0 ? commandId : undefined), {
        concurrency: 1,
        discard: true,
      }).pipe(Effect.forkIn(scope), Effect.flatMap(Fiber.join));
  }),
);
