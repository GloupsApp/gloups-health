// The meals an earlier build left waiting in a list of its own. Delete this file
// two builds after the first that holds it, with what shows `LostMeals`.
import { Outbox } from "@gloups/client/Outbox";
import { PhotoFiles, photoKey } from "@gloups/client/photos";
import { personStore } from "@gloups/client/storage";
import { Draft } from "@gloups/client/Write";
import { favoriteLineSchema } from "@gloups/contracts";
import { type DayId, dayOf } from "@gloups/domain/Day/Day.id";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { PersonId } from "@gloups/domain/Person.id";
import { DAY_MS, dayKey } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { declared, MealType } from "@gloups/domain/rules/meal";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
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
});
type Entry = typeof Entry.Type;

/** A meal typed in, or put back after it was removed. */
const Typed = Schema.fromJsonString(
  Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    eatenAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
    mealType: Schema.optionalKey(MealType),
    items: Schema.NonEmptyArray(favoriteLineSchema),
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
  /** What the server made of it, if it did. Null for a title only a reading gives. */
  readonly meal: {
    readonly day: DayId;
    readonly eatenAt: number;
    readonly title: string | null;
  };
}

const handed = <
  W extends {
    readonly write: { readonly day: DayId; readonly eatenAt: number };
  },
>(
  asked: W,
  title: string | null
): Option.Option<Handed> =>
  Option.map(Schema.decodeUnknownOption(Draft)(asked), (draft) => ({
    draft,
    meal: { day: asked.write.day, eatenAt: asked.write.eatenAt, title },
  }));

/**
 * The entry as the outbox keeps it. None for one that names a meal or a product
 * only the old server could look up, or that no command accepts.
 */
const draftOf = (asked: Asked): Option.Option<Handed> => {
  const { kind, path = "/meals" } = asked.entry;

  if (kind === "post") {
    return path === "/meals"
      ? Option.flatMap(mealOf(asked), (meal) => handed(meal, meal.write.title))
      : Option.none();
  }

  return handed(readingOf(asked), null);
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

        const lose = SubscriptionRef.updateEffect(lost, (count) =>
          Effect.as(own.set(LOST_KEY, String(count + 1)), count + 1)
        );

        /** Whether the server made the meal, and its answer was lost. */
        const isThere = ({ day, eatenAt, title }: Handed["meal"]) =>
          api.DaySheet.snapshot(day).pipe(
            Effect.timeout("30 seconds"),
            Effect.map(({ state }) =>
              Arr.some(
                state?.meals ?? [],
                (meal) =>
                  meal.eatenAt === eatenAt &&
                  // Every meal typed in for a past day was put at noon.
                  (title === null || meal.title === title)
              )
            )
          );

        const handOver = Effect.fnUntraced(function* (row: unknown) {
          const read = Schema.decodeUnknownOption(Entry)(row);

          if (Option.isNone(read)) {
            return yield* lose;
          }

          const entry = read.value;
          const now = yield* Clock.currentTimeMillis;
          const timeZone = yield* phoneZone;
          const language = yield* spokenLanguage;
          const draft = draftOf({ entry, person, language, timeZone });

          if (
            Option.isNone(draft) ||
            now - DateTime.toEpochMillis(entry.createdAt) > EXPIRY_MS
          ) {
            yield* files.remove(photoOf(entry));

            return yield* lose;
          }

          if (yield* isThere(draft.value.meal)) {
            return yield* files.remove(photoOf(entry));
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

          for (const [place, row] of rows.value.entries()) {
            yield* handOver(row);
            // One by one: an app killed here must not send the same meal twice.
            const left = Arr.drop(rows.value, place + 1);
            const json = yield* Schema.encodeEffect(Rows)(left);
            yield* store.set(QUEUE_KEY, json);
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
        });
      })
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
