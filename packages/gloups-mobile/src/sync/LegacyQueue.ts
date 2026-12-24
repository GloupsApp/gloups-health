// The meals an earlier build left waiting in a list of its own. Delete this file
// two builds after the first that holds it, with what shows
// `LostMeals` and `LegacyMeals`.
import { Outbox } from "@gloups/client/Outbox";
import { PhotoFiles, photoKey } from "@gloups/client/photos";
import { personStore } from "@gloups/client/storage";
import { Draft } from "@gloups/client/Write";
import {
  nonNegative,
  nonNegativeInt,
  positive,
  text,
  withDefault,
} from "@gloups/domain/Ai/limits";
import { type DayId, dayOf } from "@gloups/domain/Day/Day.id";
import type { DayMeal } from "@gloups/domain/Day/Meal";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { PersonId } from "@gloups/domain/Person.id";
import { DAY_MS, dayKey } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { declared, type MealSource, MealType } from "@gloups/domain/rules/meal";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Str from "effect/String";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Command from "effect/ui/Command";
import * as Query from "effect/ui/Query";

import { Files } from "#native/services/Files";
import { Locales } from "#native/services/Locales";

import { spokenLanguage } from "./language.ts";
import { phoneZone } from "./moments.ts";
import { keepPhoto } from "./WaitingPhotos.ts";

const QUEUE_KEY = "gloups.pendingQueue";
/** The day an earlier build saved. `SavedDay` took its place. */
const DAY_KEY = "gloups.day";
const LOST_KEY = "legacy.lost";

/** A meal a week old is no longer worth landing in a day long closed. */
const EXPIRY_MS = 7 * DAY_MS;
/**
 * How long a first send took at most before its answer was lost. The server has
 * the time it began, and the entry the time it was lost.
 */
const FIRST_SEND_MS = Duration.toMillis("5 minutes");

const Entry = Schema.Struct({
  /** The name the server knew the meal by, and its name from now on. */
  id: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
  kind: Schema.Literals(["text", "photo", "post"]),
  /** The sentence, the file of the photo, or the body to post. */
  payload: Schema.String,
  /** Where the body goes: a meal typed in, repeated, or scanned. */
  path: Schema.optionalKey(Schema.String),
  note: Schema.optionalKey(Schema.String),
  depth: Schema.optionalKey(
    Schema.Struct({ distanceCm: Schema.Finite, frameWidthCm: Schema.Finite })
  ),
  /** Written here: the server was asked, and has no meal of it. */
  asked: Schema.optionalKey(Schema.Boolean),
});
type Entry = typeof Entry.Type;
const encode = Schema.encodeEffect(Entry);

/** All rows of a list are asked of at once, so one that was says it of all. */
const isAsked = Schema.is(Schema.Struct({ asked: Schema.Literal(true) }));

/** A food as that build wrote it, which left out what it had nothing to say of. */
const Food = Schema.Struct({
  name: text(1, 80),
  hidden: withDefault(Schema.Boolean, false),
  quantity: positive,
  unit: text(1, 24),
  grams: nonNegative.pipe(Schema.NullOr, withDefault(null)),
  kcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: withDefault(nonNegative, 0),
  alcoholG: withDefault(nonNegative, 0),
});

/** A meal typed in, or put back after it was removed. */
const Typed = Schema.fromJsonString(
  Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    eatenAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
    mealType: Schema.optionalKey(MealType),
    items: Schema.NonEmptyArray(Food),
  })
);

const Rows = Schema.Unknown.pipe(Schema.Array, Schema.fromJsonString);

interface Asked {
  readonly entry: Entry;
  readonly person: PersonId;
  readonly language: Language;
  readonly timeZone: string;
}

/** The file of a photo, by its name: an update of the app moves its folder. */
const photoOf = ({ id }: Pick<Entry, "id">) => `${id}.jpg`;

const readingOf = ({ entry, language, person, timeZone }: Asked) => {
  const eatenAt = DateTime.toEpochMillis(entry.createdAt);
  const day = dayOf(person, dayKey(eatenAt, timeZone));
  const mealId = entry.id;
  const isPhoto = entry.kind === "photo";

  return {
    write: {
      _tag: "AskEstimate",
      aim: {
        _tag: "NewMeal",
        evidence: isPhoto
          ? {
              _tag: "Photo",
              depth: entry.depth ?? null,
              key: photoKey({ day, mealId, position: 0 }),
              note: entry.note ?? null,
            }
          : { _tag: "Words", spoken: false, text: entry.payload },
      },
      day,
      eatenAt,
      language,
      mealId,
      readingId: mealId,
    },
    ...(isPhoto && { photo: photoOf(entry) }),
  };
};

const mealOf = ({ entry, person, timeZone }: Asked) =>
  Option.map(
    Schema.decodeOption(Typed)(entry.payload),
    ({ eatenAt = entry.createdAt, items, mealType, title }) => {
      const at = DateTime.toEpochMillis(eatenAt);

      return {
        write: {
          _tag: "LogMeal",
          day: dayOf(person, dayKey(at, timeZone)),
          eatenAt: at,
          items: Arr.map(items, ({ hidden, name, ...portion }) =>
            declared({ hidden, name, portion })
          ),
          mealId: entry.id,
          mealType: mealType ?? mealTypeAt(at, timeZone),
          photos: [],
          source: "manual",
          spread: 0,
          title: title ?? items[0].name,
        },
      };
    }
  );

interface Handed {
  readonly draft: Draft;
  /** Where the server may have it already, from a send whose answer was lost. */
  readonly days: readonly DayId[];
  /** Whether a meal of theirs is what it made of that send. */
  readonly isMadeOf: (meal: DayMeal) => boolean;
}

const handedReading = (asked: Asked): Option.Option<Handed> => {
  const { entry, person, timeZone } = asked;
  const lostAt = DateTime.toEpochMillis(entry.createdAt);
  const sentAt = lostAt - FIRST_SEND_MS;
  // The queue says of no sentence that it was spoken.
  const sources: readonly MealSource[] =
    entry.kind === "photo" ? ["photo"] : ["text", "voice"];

  return Option.map(
    Schema.decodeUnknownOption(Draft)(readingOf(asked)),
    (draft) => ({
      draft,
      days: Arr.dedupe(
        Arr.map([sentAt, lostAt], (at) => dayOf(person, dayKey(at, timeZone)))
      ),
      isMadeOf: ({ eatenAt, source }) =>
        Arr.contains(sources, source) && eatenAt >= sentAt && eatenAt <= lostAt,
    })
  );
};

/** One typed in tells its time itself, the same at each send. */
const handedMeal = (asked: Asked): Option.Option<Handed> =>
  Option.gen(function* () {
    const meal = yield* mealOf(asked);
    const draft = yield* Schema.decodeUnknownOption(Draft)(meal);
    const { day, eatenAt, title } = meal.write;

    return {
      draft,
      days: [day],
      // Every meal typed in for a past day was put at noon.
      isMadeOf: (one) => one.eatenAt === eatenAt && one.title === title,
    };
  });

/**
 * The entry as the outbox keeps it. None for one that names a meal or a product
 * only the old server could look up, or that no command accepts.
 */
const handed = (asked: Asked): Option.Option<Handed> => {
  const { kind, path = "/meals" } = asked.entry;

  if (kind === "post") {
    return path === "/meals" ? handedMeal(asked) : Option.none();
  }

  return handedReading(asked);
};

/** Hands the meals an earlier build kept to the outbox, once. */
export class LegacyQueue extends Context.Service<
  LegacyQueue,
  {
    /**
     * Does it, or what is left of it. Without a network it waits: the server
     * may hold a meal whose answer was lost, and is asked first.
     */
    readonly convert: Effect.Effect<void>;
    /** How many are still to hand over: signing out would lose them. */
    readonly waiting: SubscriptionRef.SubscriptionRef<number>;
    /** How many could not be handed over, until the person was told. */
    readonly lost: SubscriptionRef.SubscriptionRef<number>;
    readonly acknowledge: Effect.Effect<void>;
  }
>()("@gloups/mobile/sync/LegacyQueue") {
  static readonly layer = (person: PersonId) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const api = yield* GloupsApi.Client;
        const files = yield* PhotoFiles;
        const outbox = yield* Outbox;
        const context = yield* Effect.context<
          Files | KeyValueStore.KeyValueStore | Locales
        >();
        const store = Context.get(context, KeyValueStore.KeyValueStore);
        const own = yield* Layer.build(personStore(person)).pipe(
          Effect.map(Context.get(KeyValueStore.KeyValueStore))
        );
        const before = yield* own.get(LOST_KEY).pipe(
          Effect.map((stored) =>
            Option.getOrElse(Num.parse(stored ?? "0"), () => 0)
          ),
          Effect.orElseSucceed(() => 0)
        );
        const lost = yield* SubscriptionRef.make(before);
        const waiting = yield* store.get(QUEUE_KEY).pipe(
          Effect.map((stored) =>
            Option.match(Schema.decodeUnknownOption(Rows)(stored), {
              onNone: () => 0,
              onSome: Arr.length,
            })
          ),
          Effect.orElseSucceed(() => 0),
          Effect.flatMap(SubscriptionRef.make)
        );

        const lose = SubscriptionRef.updateEffect(lost, (count) =>
          Effect.as(own.set(LOST_KEY, String(count + 1)), count + 1)
        );

        /** A row, and what becomes of it: nothing for one nobody can read, or a week old. */
        const read = Effect.fnUntraced(function* (row: unknown) {
          const now = yield* Clock.currentTimeMillis;
          const timeZone = yield* phoneZone;
          const language = yield* spokenLanguage;
          const entry = Schema.decodeUnknownOption(Entry)(row);

          return {
            entry,
            handed: entry.pipe(
              Option.filter(
                ({ createdAt }) =>
                  now - DateTime.toEpochMillis(createdAt) <= EXPIRY_MS
              ),
              Option.flatMap((one) =>
                handed({ entry: one, person, language, timeZone })
              )
            ),
          };
        });

        const mealsOn = (day: DayId) =>
          api.DaySheet.snapshot(day).pipe(
            Effect.timeout("30 seconds"),
            Effect.map(({ state }) => state?.meals ?? [])
          );

        const keep = Effect.fnUntraced(function* (rows: readonly unknown[]) {
          const json = yield* Schema.encodeEffect(Rows)(rows);
          yield* store.set(QUEUE_KEY, json);
          yield* SubscriptionRef.set(waiting, rows.length);
        });

        /**
         * Leaves out what the server made of a send whose answer was lost. All
         * at once, before any is handed over: a meal this build sends would pass
         * for the answer to the next one.
         */
        const leaveOutMade = Effect.fnUntraced(function* (
          rows: readonly unknown[]
        ) {
          const claimed = new Set<string>();
          const left: unknown[] = [];
          const photos: string[] = [];

          for (const row of rows) {
            const one = yield* read(row);

            if (Option.isNone(one.entry) || Option.isNone(one.handed)) {
              left.push(row);
              continue;
            }

            const { days, isMadeOf } = one.handed.value;
            const meals = yield* Effect.forEach(days, mealsOn, {
              concurrency: 1,
            });
            // Each is the answer to one send only.
            const made = Arr.findFirst(
              Arr.flatten(meals),
              (meal) => !claimed.has(meal.id) && isMadeOf(meal)
            );

            if (Option.isSome(made)) {
              claimed.add(made.value.id);
              photos.push(photoOf(one.entry.value));
            } else {
              const asked = yield* encode({ ...one.entry.value, asked: true });
              left.push(asked);
            }
          }

          yield* keep(left);
          yield* Effect.forEach(photos, files.remove, {
            concurrency: 1,
            discard: true,
          });

          return left;
        });

        const handOver = Effect.fnUntraced(function* (row: unknown) {
          const { entry: found, handed: draft } = yield* read(row);

          if (Option.isNone(found)) {
            return yield* lose;
          }

          const entry = found.value;

          if (Option.isNone(draft)) {
            yield* files.remove(photoOf(entry));

            return yield* lose;
          }

          if (
            entry.kind === "photo" &&
            !Str.startsWith(entry.payload, "file:")
          ) {
            // The oldest builds kept the photo itself in the list.
            const photo = Base64.decode(entry.payload);

            if (Result.isFailure(photo)) {
              return yield* lose;
            }

            yield* keepPhoto(photoOf(entry), { bytes: photo.success });
          }

          return yield* outbox.add(draft.value.draft, `legacy.${entry.id}`);
        });

        const turn = yield* Semaphore.make(1);
        const convert = Effect.gen(function* () {
          yield* store.remove(DAY_KEY);
          const stored = yield* store.get(QUEUE_KEY);

          if (stored === undefined) {
            return;
          }

          const rows = Schema.decodeOption(Rows)(stored);

          if (Option.isNone(rows)) {
            yield* lose;

            return yield* store.remove(QUEUE_KEY);
          }

          let left = rows.value;

          if (!Arr.some(left, isAsked)) {
            left = yield* leaveOutMade(left);
          }

          while (Arr.isReadonlyArrayNonEmpty(left)) {
            yield* handOver(left[0]);
            // One by one: an app killed here must not send the same meal twice.
            left = Arr.drop(left, 1);
            yield* keep(left);
          }

          return yield* store.remove(QUEUE_KEY);
        }).pipe(
          Effect.withSpan("LegacyQueue.convert"),
          // What is left waits for the next time, whatever went wrong: a server
          // that breaks on the question must not end what asks it again.
          Effect.ignoreCause,
          Effect.provideContext(context),
          (work) => turn.withPermit(work)
        );

        return LegacyQueue.of({
          acknowledge: Effect.ignore(own.remove(LOST_KEY)).pipe(
            Effect.andThen(SubscriptionRef.set(lost, 0))
          ),
          convert,
          lost,
          waiting,
        });
      })
    );
}

/**
 * How many meals of an earlier build no server has heard of yet. They show on
 * no day, so the banner of what waits counts them, and signing out warns of them.
 */
export class LegacyMeals extends Query.StreamService<LegacyMeals>()(
  "sync/LegacyMeals",
  { success: Schema.Int }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      LegacyQueue,
      ({ waiting }) =>
        () =>
          SubscriptionRef.changes(waiting)
    )
  );
}

/** How many meals of an earlier build could not be sent, for the banner of what was dropped. */
export class LostMeals extends Query.StreamService<LostMeals>()(
  "sync/LostMeals",
  { success: Schema.Int }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      LegacyQueue,
      ({ lost }) =>
        () =>
          SubscriptionRef.changes(lost)
    )
  );
}

/** The person has read of them. */
export class ForgetLostMeals extends Command.Service<ForgetLostMeals>()(
  "sync/ForgetLostMeals",
  { success: Schema.Void }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      LegacyQueue,
      ({ acknowledge }) =>
        () =>
          acknowledge
    )
  );
}
