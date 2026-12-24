// What the meal pages write. Each write ends once it has begun, whatever
// becomes of its page, and shows on the day at once: see `@gloups/client`.
import { Outbox } from "@gloups/client/Outbox";
import { PhotoFiles, photoKey } from "@gloups/client/photos";
import type { Draft } from "@gloups/client/Write";
import { AskEstimate } from "@gloups/domain/Day/AskEstimate.command";
import { dateOf, DayId } from "@gloups/domain/Day/Day.id";
import { DismissReading } from "@gloups/domain/Day/DismissReading.command";
import { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { DayMeal } from "@gloups/domain/Day/Meal";
import { Aim, Depth } from "@gloups/domain/Day/Reading";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { PinFavorite } from "@gloups/domain/Kitchen/PinFavorite.command";
import { UnpinFavorite } from "@gloups/domain/Kitchen/UnpinFavorite.command";
import { UseFavorite } from "@gloups/domain/Kitchen/UseFavorite.command";
import { MealTip } from "@gloups/domain/Library/tips";
import { PersonId } from "@gloups/domain/Person.id";
import { Instant, IsoDate } from "@gloups/domain/rules/calendar";
import { snapshot } from "@gloups/domain/rules/favorite";
import { Language } from "@gloups/domain/rules/language";
import { MealType, totalsOf } from "@gloups/domain/rules/meal";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { ToastEffect } from "#kit/Toasts";
import { undoing } from "#kit/undoing";
import { Files } from "#native/services/Files";
import { Haptics } from "#native/services/Haptics";
import { keepPhoto } from "#sync/WaitingPhotos";

import { ShrinkShot } from "./components/PhotoConfirmation.ts";
import { FindShot } from "./components/PlatePicture.ts";
import { draftOf, MealEdit, sentence } from "./edits.ts";
import { dayAt, moment, notedAt } from "./moment.ts";
import { shotName, shotsFolder } from "./shots.ts";
import { again, Known } from "./usual.ts";

/** The phone could not store it, so nothing was kept. */
export const NotKept = Schema.TaggedStruct("NotKept", {});

const newName = Effect.sync(() => SecureRandom.uuidV4Unsafe());

const notKept = Effect.mapError(() => NotKept.make({}));

/** Keeps a write under a name of its own. */
const keeper = Effect.map(Outbox, ({ add }) =>
  Effect.fnUntraced(function* (draft: Draft) {
    const commandId = yield* newName;
    yield* add(draft, commandId);
  })
);

/** Builds a write. One with a figure the journal does not take is not kept. */
const built = <A>(make: () => A) =>
  Effect.try({ catch: () => NotKept.make({}), try: make });

/** What a toast says of a write, with the way back. */
export const Told = Schema.Struct({
  message: Schema.String,
  action: Schema.optional(
    Schema.Struct({ label: Schema.String, run: ToastEffect })
  ),
});

/** Set once the person was told that a meal goes by what it holds. */
const EXPLAINED_KEY = "gloups.momentExplained";

/** Whether to explain now, which is done once. */
const explains = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;

  if ((yield* store.get(EXPLAINED_KEY)) !== undefined) {
    return false;
  }

  yield* store.set(EXPLAINED_KEY, "1");

  return true;
}).pipe(Effect.orElseSucceed(() => false));

/**
 * Logs a meal whose foods are known, and answers what to say of it once its
 * page is gone: a sheet hides toasts.
 */
export class LogKnown extends Command.Service<LogKnown>()("meals/LogKnown", {
  args: {
    known: Known,
    /** The day a past meal is added to. */
    date: Schema.optional(Schema.String),
    /** Where it goes, when it is not for the clock to say. */
    mealType: Schema.optional(MealType),
    person: PersonId,
    language: Language,
    /** Whether the server answers, or the meal waits. */
    online: Schema.Boolean,
  },
  success: Told,
  error: NotKept,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* keeper;
      const haptics = yield* Haptics;
      const store = yield* KeyValueStore.KeyValueStore;
      const undo = yield* undoing;

      return Effect.fn("meals/LogKnown")(
        function* ({ date, known, language, mealType, online, person }) {
          const at = yield* moment;
          const eatenAt = notedAt({ at, date });
          const usual = mealTypeAt(eatenAt, at.zone);
          const filed = mealType ?? usual;
          const day = dayAt({ at, date, person });
          const { favorite, items, source, spread, title } = known;
          const mealId = yield* newName;

          const write = yield* built(() =>
            LogMeal.make({
              day,
              eatenAt,
              items,
              mealId,
              mealType: filed,
              photos: [],
              source,
              spread,
              title,
            })
          );
          yield* keep({ write });

          if (favorite !== null) {
            const { id: favoriteId, uses } = favorite;
            // The meal is logged either way: a use left uncounted is no failure.
            yield* Effect.ignore(
              keep({ uses, write: UseFavorite.make({ favoriteId, person }) })
            );
          }

          yield* haptics.play("success");

          if (!online) {
            return { message: t(language, "logging.logged.queued") };
          }

          const said = t(language, `logging.logged.added.${filed}`, {
            calories: formatCalories(totalsOf(known).totalKcal, language),
          });
          // The moment surprises only when the clock would have said another.
          const isExplained =
            filed !== usual &&
            (yield* Effect.provideService(
              explains,
              KeyValueStore.KeyValueStore,
              store
            ));

          return {
            action: {
              label: t(language, "logging.logged.undo"),
              run: undo({
                failed: t(language, "logging.logged.undoFailed"),
                run: keep({ write: RemoveMeal.make({ day, mealId }) }),
              }),
            },
            message: isExplained
              ? t(language, "logging.logged.momentExplained", { said })
              : said,
          };
        },
        notKept,
        Effect.uninterruptible
      );
    })
  );
}

/** Takes a meal off its day, and answers what to say of it, with the way back. */
export class DeleteMeal extends Command.Service<DeleteMeal>()(
  "meals/DeleteMeal",
  {
    args: { day: DayId, meal: DayMeal, language: Language },
    success: Told,
    error: NotKept,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* keeper;
      const haptics = yield* Haptics;
      const undo = yield* undoing;

      return Effect.fn("meals/DeleteMeal")(
        function* ({ day, language, meal }) {
          yield* haptics.play("warning");
          yield* keep({ write: RemoveMeal.make({ day, mealId: meal.id }) });

          const { favorite: _, ...foods } = again(meal);
          const { eatenAt, mealType } = meal;
          // The same foods at the same hour, without the photo, which is gone.
          const restore = Effect.gen(function* () {
            const mealId = yield* newName;

            yield* keep({
              write: LogMeal.make({
                ...foods,
                day,
                eatenAt,
                mealId,
                mealType,
                photos: [],
              }),
            });
          });

          return {
            action: {
              label: t(language, "logging.logged.undo"),
              run: undo({
                failed: t(language, "logging.meal.restoreFailed"),
                run: restore,
              }),
            },
            message: t(language, "logging.meal.deleted"),
          };
        },
        notKept,
        Effect.uninterruptible
      );
    })
  );
}

/** Changes a meal that is there. */
export class ChangeMeal extends Command.Service<ChangeMeal>()(
  "meals/ChangeMeal",
  {
    args: {
      day: DayId,
      edit: MealEdit,
      language: Language,
      meal: DayMeal,
      /** The person's latest meals, which tell the hours they keep. */
      recent: Schema.Array(
        Schema.Struct({ eatenAt: Instant, mealType: MealType })
      ),
    },
    success: Schema.Void,
    error: NotKept,
  }
) {
  static readonly layer = this.toLayer(
    Effect.map(keeper, (keep) =>
      Effect.fn("meals/ChangeMeal")(
        function* (change) {
          const { zone } = yield* moment;
          const name = yield* newName;
          const draft = yield* built(() => draftOf({ ...change, name, zone }));

          if (draft !== null) {
            yield* keep(draft);
          }
        },
        notKept,
        Effect.uninterruptible
      )
    )
  );
}

/** Something for the model to read. */
const Evidence = Schema.Union([
  Schema.TaggedStruct("Words", { text: Schema.String }),
  Schema.TaggedStruct("Shot", {
    /** A picture already made small, in the cache. */
    uri: Schema.String,
    note: Schema.NullOr(Schema.String),
    depth: Schema.NullOr(Depth),
  }),
]);

const within = (value: number, most: number) => value > 0 && value <= most;

/** What the sensor measured, when it makes sense at a table. */
const measured = (depth: Depth | null) =>
  depth !== null &&
  within(depth.distanceCm, 300) &&
  within(depth.frameWidthCm, 200)
    ? depth
    : null;

/** Asks what was eaten, and answers the day and the name the meal will have. */
export class AskMeal extends Command.Service<AskMeal>()("meals/AskMeal", {
  args: {
    evidence: Evidence,
    date: Schema.optional(Schema.String),
    person: PersonId,
    language: Language,
  },
  success: Schema.Struct({ date: IsoDate, mealId: Schema.String }),
  error: NotKept,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* keeper;
      const files = yield* Files;
      const waiting = yield* PhotoFiles;

      /** The photo twice: one waits to be sent, one is looked at meanwhile. */
      const keepShot = Effect.fnUntraced(
        function* (uri: string, name: string) {
          const photo = yield* files.read(uri);
          const folder = yield* shotsFolder;
          yield* keepPhoto(name, { bytes: photo });
          // Only the last one is looked at.
          yield* files.remove(folder);
          yield* files.makeDirectory(folder);
          yield* files.move(uri, `${folder}${name}`);
        },
        Effect.provideService(Files, files)
      );

      return Effect.fn("meals/AskMeal")(
        function* ({ date, evidence, language, person }) {
          const at = yield* moment;
          const mealId = yield* newName;
          const readingId = yield* newName;
          const day = dayAt({ at, date, person });
          const ask = (aim: Aim) =>
            AskEstimate.make({
              aim,
              day,
              eatenAt: notedAt({ at, date }),
              language,
              mealId,
              readingId,
            });

          if (Predicate.isTagged(evidence, "Words")) {
            const text = sentence(evidence.text);
            yield* keep({
              write: ask({
                _tag: "NewMeal",
                evidence: { _tag: "Words", spoken: false, text },
              }),
            });
          } else {
            const { depth, note, uri } = evidence;
            const photo = shotName(mealId);
            const key = photoKey({ day, mealId, position: 0 });
            yield* keepShot(uri, photo);
            yield* keep({
              photo,
              write: ask({
                _tag: "NewMeal",
                evidence: { _tag: "Photo", depth: measured(depth), key, note },
              }),
            }).pipe(Effect.onError(() => waiting.remove(photo)));
          }

          return { date: dateOf(day), mealId };
        },
        notKept,
        Effect.uninterruptible
      );
    })
  );
}

/**
 * Asks the same thing again, for the same meal: however often it is asked, it
 * is one meal. The server has the photo already.
 */
export class AskAgain extends Command.Service<AskAgain>()("meals/AskAgain", {
  args: {
    aim: Aim,
    day: DayId,
    eatenAt: Instant,
    language: Language,
    mealId: Schema.String,
  },
  success: Schema.Void,
  error: NotKept,
}) {
  static readonly layer = this.toLayer(
    Effect.map(keeper, (keep) =>
      Effect.fn("meals/AskAgain")(
        function* ({ aim, ...asked }) {
          yield* keep({
            write: AskEstimate.make({
              ...asked,
              aim,
              readingId: yield* newName,
            }),
          });
        },
        notKept,
        Effect.uninterruptible
      )
    )
  );
}

/** Sends now what the server broke on, without its wait. */
export class SendNow extends Command.Service<SendNow>()("meals/SendNow", {}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ retry }) =>
        () =>
          retry
    )
  );
}

/**
 * Lets go of a question that ended with nothing, once the person was told: the
 * write that waits, or the reading that failed.
 */
export class LetGo extends Command.Service<LetGo>()("meals/LetGo", {
  args: {
    commandId: Schema.NullOr(Schema.String),
    day: DayId,
    readingId: Schema.NullOr(Schema.String),
  },
}) {
  static readonly layer = this.toLayer(
    Effect.map(Outbox, ({ add, forget }) =>
      Effect.fn("meals/LetGo")(function* ({ commandId, day, readingId }) {
        if (commandId !== null) {
          yield* forget(commandId);
        }

        if (readingId !== null) {
          // Under the reading's own name: told twice, it is let go of once.
          yield* Effect.ignore(
            add(
              { write: DismissReading.make({ day, readingId }) },
              `dismiss:${readingId}`
            )
          );
        }
      }, Effect.uninterruptible)
    )
  );
}

/**
 * What could make a meal just read lighter, asked once it is shown. A command
 * and not a query: a query asks again each time the app comes back, and the
 * model is paid each time.
 */
export class ReadTips extends Command.Service<ReadTips>()("meals/ReadTips", {
  args: { day: DayId, language: Language, mealId: Schema.String },
  success: Schema.Array(MealTip),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      GloupsApi.Client,
      (api) => (meal) =>
        // Most answers are empty, and a failure is nothing to propose.
        Effect.orElseSucceed(api.MealTips(meal), () => [])
    )
  );
}

/** Keeps a meal, or one of its foods, as a favourite. */
export class Pin extends Command.Service<Pin>()("meals/Pin", {
  args: {
    person: PersonId,
    meal: DayMeal,
    itemId: Schema.NullOr(Schema.String),
  },
  success: Schema.Void,
  error: NotKept,
}) {
  static readonly layer = this.toLayer(
    Effect.map(keeper, (keep) =>
      Effect.fn("meals/Pin")(
        function* ({ itemId, meal, person }) {
          const copy = snapshot(meal, itemId);

          if (copy !== null) {
            const favorite = { ...copy, id: yield* newName };
            const write = yield* built(() =>
              PinFavorite.make({ favorite, person })
            );
            yield* keep({ write });
          }
        },
        notKept,
        Effect.uninterruptible
      )
    )
  );
}

export class Unpin extends Command.Service<Unpin>()("meals/Unpin", {
  args: { person: PersonId, favoriteId: Schema.String },
  success: Schema.Void,
  error: NotKept,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      keeper,
      (keep) => (unpinned) =>
        keep({ write: UnpinFavorite.make(unpinned) }).pipe(
          notKept,
          Effect.uninterruptible
        )
    )
  );
}

/** All of them, over the outbox of whoever is signed in. */
export const layer = Layer.mergeAll(
  AskAgain.layer,
  AskMeal.layer,
  ChangeMeal.layer,
  DeleteMeal.layer,
  FindShot.layer,
  ShrinkShot.layer,
  LetGo.layer,
  LogKnown.layer,
  Pin.layer,
  ReadTips.layer,
  SendNow.layer,
  Unpin.layer
);
