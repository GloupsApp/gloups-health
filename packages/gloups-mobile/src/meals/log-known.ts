import { newId, NotKept, notKept, Outbox } from "@gloups/client/Outbox";
import { PhotoFiles, photoKey } from "@gloups/client/photos";
import { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { UseFavorite } from "@gloups/domain/Kitchen/UseFavorite.command";
import { PersonId } from "@gloups/domain/Person.id";
import { Language } from "@gloups/domain/rules/language";
import { MealType, totalsOf } from "@gloups/domain/rules/meal";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { makeKeepPackaging } from "#catalogue/packaging";
import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { ToastEffect } from "#kit/Toasts";
import { undoing } from "#kit/undoing";
import { Haptics } from "#native/services/Haptics";
import { phoneTime } from "#sync/clock";

import { dayAt, notedAt } from "./moment.ts";
import { Known } from "./usual.ts";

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

const Meal = Schema.Struct({
  known: Known,
  /** The day a past meal is added to. */
  date: Schema.optional(Schema.String),
  /** The meal that could not be read, whose place it takes with its photo. */
  instead: Schema.optional(Schema.String),
  /** Where it goes, when it is not for the clock to say. */
  mealType: Schema.optional(MealType),
  /** The product whose packaging is its photo, when that comes in time. */
  barcode: Schema.optional(Schema.String),
  person: PersonId,
  language: Language,
  /** Whether the server answers, or the meal waits. */
  online: Schema.Boolean,
});

/**
 * Logs a meal whose foods are known, whatever it is: a habit, a favourite, a
 * past meal, a product, foods typed in. It answers what to say of it once its
 * page is gone, since a sheet hides toasts, and it ends even if that page
 * closes meanwhile.
 */
export class LogKnown extends Command.Service<LogKnown>()("meals/LogKnown", {
  args: Meal,
  success: Told,
  error: NotKept,
}) {}

/** Provide it for as long as someone is signed in: a page is gone too soon. */
export const LogKnownLive = LogKnown.toLayer(
  Effect.gen(function* () {
    const { add, current, forget } = yield* Outbox;
    const haptics = yield* Haptics;
    const store = yield* KeyValueStore.KeyValueStore;
    const waiting = yield* PhotoFiles;
    const keepPackaging = yield* makeKeepPackaging;
    const undo = yield* undoing;
    const scope = yield* Effect.scope;

    /** Gives up the questions about this meal that still wait to be asked. */
    const giveUp = Effect.fnUntraced(function* (mealId: string) {
      const { entries } = yield* current;
      const asks = Arr.filter(
        entries,
        ({ committed, draft: { write } }) =>
          committed === null &&
          Predicate.isTagged(write, "AskEstimate") &&
          write.mealId === mealId
      );
      yield* Effect.forEach(asks, ({ commandId }) => forget(commandId), {
        concurrency: 1,
        discard: true,
      });
    });

    const log = Effect.fn("meals/LogKnown")(function* ({
      barcode,
      date,
      instead,
      known,
      language,
      mealType,
      online,
      person,
    }: typeof Meal.Type) {
      const at = yield* phoneTime;
      const eatenAt = notedAt({ at, date });
      const usual = mealTypeAt(eatenAt, at.zone);
      const filed = mealType ?? usual;
      const day = dayAt({ at, date, person });
      const { favorite, items, source, spread, title } = known;
      const mealId = instead ?? (yield* newId);
      const file = `${mealId}.jpg`;
      const isPictured =
        barcode !== undefined && (yield* keepPackaging(barcode, file));

      // A command is stricter than what was once logged or pinned.
      yield* LogMeal.makeEffect({
        day,
        eatenAt,
        items,
        mealId,
        mealType: filed,
        photos: isPictured ? [photoKey({ day, mealId, position: 0 })] : [],
        source,
        spread,
        title,
      }).pipe(
        Effect.mapError(() => notKept),
        Effect.flatMap((write) =>
          add(isPictured ? { photo: file, write } : { write })
        ),
        Effect.onError(() => (isPictured ? waiting.remove(file) : Effect.void))
      );

      if (instead !== undefined) {
        yield* giveUp(instead);
      }

      if (favorite !== null) {
        const { id: favoriteId, uses } = favorite;
        // The meal is logged either way: a use left uncounted is no failure.
        yield* Effect.ignore(
          add({ uses, write: UseFavorite.make({ favoriteId, person }) })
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
            run: add({ write: RemoveMeal.make({ day, mealId }) }),
          }),
        },
        message: isExplained
          ? t(language, "logging.logged.momentExplained", { said })
          : said,
      };
    });

    return (asked) =>
      log(asked).pipe(Effect.forkIn(scope), Effect.flatMap(Fiber.join));
  })
);
