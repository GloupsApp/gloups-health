// What the phone remembers of the kitchen by itself.
import { personStore } from "@gloups/client/storage";
import { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { Choices, usualChoices } from "./week.ts";

/** As every build before kept it. */
const CHOICES_KEY = "gloups.weekChoices";

/** Kept by an earlier build, any of them may be missing. */
const KeptChoices = Schema.fromJsonString(
  Choices.mapFields((fields) => ({
    inBox: Schema.optionalKey(fields.inBox),
    mixed: Schema.optionalKey(fields.mixed),
    mode: Schema.optionalKey(fields.mode),
  }))
);

/** The way the week was last cooked. */
export class ReadChoices extends Command.Service<ReadChoices>()(
  "plans/ReadChoices",
  { success: Choices }
) {}

const ReadChoicesLive = ReadChoices.toLayer(
  Effect.map(
    KeyValueStore.KeyValueStore,
    (store) => () =>
      store.get(CHOICES_KEY).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(KeptChoices)),
        Effect.map((kept) => ({ ...usualChoices, ...kept })),
        Effect.orElseSucceed(() => usualChoices)
      )
  )
);

/** Only a convenience: when it fails, the next visit opens as before. */
export class KeepChoices extends Command.Service<KeepChoices>()(
  "plans/KeepChoices",
  { args: { choices: Choices } }
) {}

const KeepChoicesLive = KeepChoices.toLayer(
  Effect.map(
    KeyValueStore.KeyValueStore,
    (store) =>
      ({ choices }) =>
        Schema.encodeEffect(KeptChoices)(choices).pipe(
          Effect.flatMap((json) => store.set(CHOICES_KEY, json)),
          Effect.ignore,
          Effect.uninterruptible
        )
  )
);

/**
 * How far a session is, kept on the phone: leaving it to check a message must
 * not untick its steps, nor stop the oven's timer.
 */
export const Progress = Schema.Struct({
  batchId: Schema.String,
  /** The shopping is done: the session opens on the cooking. */
  shopped: Schema.Boolean,
  /** The steps ticked off, by their place. */
  checked: Schema.Array(Schema.Int),
  /** When each timer rings, by the place of its step. */
  timers: Schema.Array(Schema.Struct({ endsAt: Schema.Int, step: Schema.Int })),
});
export type Progress = typeof Progress.Type;

/** How far this session is. The ticks of another mean nothing for it. */
export const progressOf = ({
  batchId,
  kept,
}: {
  readonly batchId: string;
  readonly kept: Progress | null;
}): Progress =>
  kept?.batchId === batchId
    ? kept
    : { batchId, checked: [], shopped: false, timers: [] };

/** Ticks a step off, or takes the tick back. */
export const toggled: {
  (step: number): (progress: Progress) => Progress;
  (progress: Progress, step: number): Progress;
} = dual(2, (progress: Progress, step: number): Progress => ({
  ...progress,
  checked: Arr.contains(progress.checked, step)
    ? Arr.filter(progress.checked, (one) => one !== step)
    : Arr.append(progress.checked, step),
}));

const PROGRESS_KEY = "cookingProgress";
const KeptProgress = Schema.fromJsonString(Progress);

/** The part of the phone's storage that is this person's. */
const ownStore = (person: PersonId) =>
  personStore(person).pipe(
    Layer.build,
    Effect.map(Context.get(KeyValueStore.KeyValueStore))
  );

/** Null when nothing was kept, or when it cannot be read. */
export const readProgress = (person: PersonId) =>
  ownStore(person).pipe(
    Effect.flatMap((own) => own.get(PROGRESS_KEY)),
    Effect.flatMap(Schema.decodeUnknownEffect(KeptProgress)),
    Effect.orElseSucceed(() => null)
  );

export class ReadProgress extends Command.Service<ReadProgress>()(
  "plans/ReadProgress",
  { args: { person: PersonId }, success: Schema.NullOr(Progress) }
) {}

const ReadProgressLive = ReadProgress.toLayer(
  Effect.map(
    KeyValueStore.KeyValueStore,
    (phone) =>
      ({ person }) =>
        Effect.provideService(
          readProgress(person),
          KeyValueStore.KeyValueStore,
          phone
        )
  )
);

export class KeepProgress extends Command.Service<KeepProgress>()(
  "plans/KeepProgress",
  { args: { person: PersonId, progress: Progress } }
) {}

const KeepProgressLive = KeepProgress.toLayer(
  Effect.map(KeyValueStore.KeyValueStore, (phone) =>
    Effect.fnUntraced(
      function* ({ person, progress }) {
        const own = yield* ownStore(person);
        const json = yield* Schema.encodeEffect(KeptProgress)(progress);
        yield* own.set(PROGRESS_KEY, json);
      },
      (keeping) => Effect.ignore(keeping),
      Effect.provideService(KeyValueStore.KeyValueStore, phone),
      Effect.uninterruptible
    )
  )
);

export const layer = Layer.mergeAll(
  ReadChoicesLive,
  KeepChoicesLive,
  ReadProgressLive,
  KeepProgressLive
);
