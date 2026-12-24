import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { SavedFavorites } from "@gloups/client/saved";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { PinnedFavorite } from "@gloups/domain/Kitchen/Favorites.state";
import { RetouchFavorite } from "@gloups/domain/Kitchen/RetouchFavorite.command";
import { UnpinFavorite } from "@gloups/domain/Kitchen/UnpinFavorite.command";
import { UseFavorite } from "@gloups/domain/Kitchen/UseFavorite.command";
import { PersonId } from "@gloups/domain/Person.id";
import { dayKey } from "@gloups/domain/rules/calendar";
import { declared, MealType, Serving } from "@gloups/domain/rules/meal";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { ToastEffect } from "#kit/Toasts";
import * as Haptics from "#native/services/Haptics";
import { phoneZone } from "#sync/moments";
import { keeping, NotKept } from "#weights/keeping";

/** One made under older rules can hold what a command no longer takes. */
const refused = () => NotKept.make({});

/** Eats a favourite now, on the phone's clock, and answers with the way back. */
export class LogFavorite extends Command.Service<LogFavorite>()(
  "favorites/LogFavorite",
  {
    args: {
      person: PersonId,
      favorite: PinnedFavorite,
      /** What to say when the meal cannot be taken back. */
      undoFailed: Schema.String,
    },
    success: Schema.Struct({ mealType: MealType, undo: ToastEffect }),
    error: NotKept,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* keeping;
      const device = yield* Native.Device;
      const { play } = yield* Haptics.Haptics;

      return Effect.fnUntraced(function* ({ favorite, person, undoFailed }) {
        const zone = yield* phoneZone;
        const at = yield* Clock.currentTimeMillis;
        const day = dayOf(person, dayKey(at, zone));
        const mealId = yield* Effect.sync(() => SecureRandom.uuidV4Unsafe());
        const mealType = mealTypeAt(at, zone);
        const meal = yield* LogMeal.makeEffect({
          day,
          eatenAt: at,
          items: Arr.map(favorite.items, declared),
          mealId,
          mealType,
          photos: [],
          source: "manual",
          spread: 0,
          title: favorite.title,
        }).pipe(Effect.mapError(refused));

        yield* keep({ write: meal });
        // It only sorts the list: the meal is logged either way.
        yield* keep({
          uses: favorite.uses,
          write: UseFavorite.make({ favoriteId: favorite.id, person }),
        }).pipe(Effect.ignore);
        yield* play("success");

        return {
          mealType,
          undo: keep({ write: RemoveMeal.make({ day, mealId }) }).pipe(
            Effect.catch(() => Alert.alert({ title: undoFailed })),
            Effect.ignore,
            Effect.provideService(Native.Device, device)
          ),
        };
      }, Effect.uninterruptible);
    })
  );
}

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
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      keeping,
      (keep) => (retouched) =>
        RetouchFavorite.makeEffect(retouched).pipe(
          Effect.mapError(refused),
          Effect.flatMap((write) => keep({ write }))
        )
    )
  );
}

export class Unpin extends Command.Service<Unpin>()("favorites/Unpin", {
  args: { person: PersonId, favoriteId: Schema.String },
  success: Schema.Void,
  error: NotKept,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      keeping,
      (keep) => (favorite) => keep({ write: UnpinFavorite.make(favorite) })
    )
  );
}

/** Reads the list again, for someone who asks. */
export class ReadAgain extends Command.Service<ReadAgain>()(
  "favorites/ReadAgain",
  { invalidates: () => [GloupsUI.FavoriteList, SavedFavorites] }
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

/** Every command of the favourites. */
export const layer = Layer.mergeAll(
  LogFavorite.layer,
  ReadAgain.layer,
  Retouch.layer,
  Unpin.layer
);
