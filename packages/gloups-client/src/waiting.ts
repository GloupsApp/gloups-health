import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as Command from 'effect/ui/Command';
import * as Query from 'effect/ui/Query';

import { Outbox, OutboxState } from './Outbox.ts';
import { Draft } from './Write.ts';

/** What waits on this phone, for `shownDay`, `shownBody` and the banner. */
export class Waiting extends Query.StreamService<Waiting>()('gloups/Waiting', { success: OutboxState }) {
  static readonly layer = Waiting.toLayer(Effect.map(Outbox, ({ changes }) => () => changes));
}

/** The phone could not store the write, so nothing was kept. */
const NotKept = Schema.TaggedStruct('NotKept', {});

/**
 * Keeps a write. It shows from `Waiting` at once: a screen has nothing to do
 * with the success. Once it runs, it ends even if the screen closes. One still
 * queued goes with its screen, so a sheet that closes as it saves leaves this
 * to the component that opened it.
 */
export class Keep extends Command.Service<Keep>()('gloups/Keep', {
  args: { draft: Draft, commandId: Schema.String },
  success: Schema.Void,
  error: NotKept,
}) {
  static readonly layer = Keep.toLayer(
    Effect.map(Outbox, ({ add }) => ({ commandId, draft }) =>
      add(draft, commandId).pipe(Effect.mapError(() => NotKept.make({}))),
    ),
  );
}
