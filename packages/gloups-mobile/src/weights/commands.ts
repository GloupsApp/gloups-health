import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { CorrectWeighIn } from "@gloups/domain/Body/CorrectWeighIn.command";
import { DeleteWeighIn } from "@gloups/domain/Body/DeleteWeighIn.command";
import { WeighIn } from "@gloups/domain/Body/WeighIn.command";
import { PersonId } from "@gloups/domain/Person.id";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { ToastEffect } from "#kit/Toasts";
import { HealthMeals } from "#sync/HealthMeals";

import { keeping, NotKept } from "./keeping.ts";

/** Keeps a weight read just now, and copies it to Health. */
export class LogWeight extends Command.Service<LogWeight>()(
  "weights/LogWeight",
  {
    args: { person: PersonId, kg: Schema.Finite },
    success: Schema.Void,
    error: NotKept,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* keeping;
      const { writeWeight } = yield* HealthMeals;

      return Effect.fnUntraced(function* ({ kg, person }) {
        // Health gives an instant back in whole seconds: the next sync then
        // finds this very reading, and does not add another.
        const now = yield* Clock.currentTimeMillis;
        const at = Math.floor(now / 1000) * 1000;
        yield* keep({ write: WeighIn.make({ at, kg, person }) });
        yield* writeWeight({ at, kg });
      }, Effect.uninterruptible);
    })
  );
}

/** Puts a reading right. */
export class CorrectWeight extends Command.Service<CorrectWeight>()(
  "weights/CorrectWeight",
  {
    args: { person: PersonId, at: Schema.Int, kg: Schema.Finite },
    success: Schema.Void,
    error: NotKept,
  }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      keeping,
      (keep) => (reading) => keep({ write: CorrectWeighIn.make(reading) })
    )
  );
}

/**
 * Takes a reading off, and answers with the way back. The way back is the
 * app's to run, so it holds all it needs, and it says so itself when it fails.
 */
export class RemoveWeight extends Command.Service<RemoveWeight>()(
  "weights/RemoveWeight",
  {
    args: {
      person: PersonId,
      at: Schema.Int,
      kg: Schema.Finite,
      /** What to say when the reading cannot be put back. */
      notRestored: Schema.String,
    },
    success: Schema.Struct({ undo: ToastEffect }),
    error: NotKept,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* keeping;
      const device = yield* Native.Device;

      return Effect.fnUntraced(function* ({ at, kg, notRestored, person }) {
        yield* keep({ write: DeleteWeighIn.make({ at, person }) });

        // At its own instant, so it is the same reading that comes back.
        return {
          undo: keep({ write: WeighIn.make({ at, kg, person }) }).pipe(
            Effect.catch(() => Alert.alert({ title: notRestored })),
            Effect.ignore,
            Effect.provideService(Native.Device, device)
          ),
        };
      });
    })
  );
}

/** Set once a finger has run along the curve: how to is not told again. */
const SCRUBBED_KEY = "gloups.progress.scrubbed";

/** Whether to say that the curve can be read with a finger. */
export class ReadScrubHint extends Command.Service<ReadScrubHint>()(
  "weights/ReadScrubHint",
  { success: Schema.Boolean }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      KeyValueStore.KeyValueStore,
      (store) => () =>
        store.get(SCRUBBED_KEY).pipe(
          Effect.map((value) => value === undefined),
          Effect.orElseSucceed(() => false)
        )
    )
  );
}

export class ForgetScrubHint extends Command.Service<ForgetScrubHint>()(
  "weights/ForgetScrubHint"
) {
  static readonly layer = this.toLayer(
    Effect.map(
      KeyValueStore.KeyValueStore,
      (store) => () => Effect.ignore(store.set(SCRUBBED_KEY, "1"))
    )
  );
}

/** What the readings of a page ask of the phone. */
export const writes = Layer.mergeAll(
  LogWeight.layer,
  CorrectWeight.layer,
  RemoveWeight.layer
);

export const scrubHint = Layer.merge(
  ReadScrubHint.layer,
  ForgetScrubHint.layer
);
