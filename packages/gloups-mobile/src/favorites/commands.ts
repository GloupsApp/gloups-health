import { GloupsUI } from "@gloups/client/GloupsUI";
import { NotKept, notKept, Outbox } from "@gloups/client/Outbox";
import { SavedFavorites } from "@gloups/client/saved";
import { RetouchFavorite } from "@gloups/domain/Kitchen/RetouchFavorite.command";
import { UnpinFavorite } from "@gloups/domain/Kitchen/UnpinFavorite.command";
import { PersonId } from "@gloups/domain/Person.id";
import { Serving } from "@gloups/domain/rules/meal";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

/** Gives a favourite another name, or other foods. */
export class Retouch extends Command.Service<Retouch>()("favorites/Retouch", {
  args: {
    person: PersonId,
    favoriteId: Schema.String,
    title: Schema.String,
    items: Schema.Array(Serving),
  },
  success: Schema.Void,
  error: NotKept,
}) {}

const RetouchLive = Retouch.toLayer(
  Effect.map(
    Outbox,
    ({ add }) =>
      (retouched) =>
        RetouchFavorite.makeEffect(retouched).pipe(
          Effect.mapError(() => notKept),
          Effect.flatMap((write) => add({ write }))
        )
  )
);

/** Takes a favourite off, wherever it is asked from. */
export class Unpin extends Command.Service<Unpin>()("favorites/Unpin", {
  args: { person: PersonId, favoriteId: Schema.String },
  success: Schema.Void,
  error: NotKept,
}) {}

export const UnpinLive = Unpin.toLayer(
  Effect.map(
    Outbox,
    ({ add }) =>
      (favorite) =>
        add({ write: UnpinFavorite.make(favorite) })
  )
);

/** Reads the list again, for someone who asks. */
export class ReadAgain extends Command.Service<ReadAgain>()(
  "favorites/ReadAgain",
  { invalidates: () => [GloupsUI.FavoriteList, SavedFavorites] }
) {}

const ReadAgainLive = ReadAgain.toLayer(() => Effect.void);

/** Every command of the favourites. */
export const layer = Layer.mergeAll(ReadAgainLive, RetouchLive, UnpinLive);
