import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { DAY_MS, dayWindow } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";

import { phoneZone } from "../../src/native/phone-zone.ts";
import { LegacyQueue, legacyQueueLive } from "../../src/sync/LegacyQueue.ts";
import {
  answers,
  date,
  eventually,
  journal,
  logged,
  makePhone,
  monday,
  now,
  sam,
  setClock,
} from "./journal.ts";

const QUEUE = "gloups.pendingQueue";
const iso = (at: number) => DateTime.formatIso(DateTime.makeUnsafe(at));
const jsonOf = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** An entry as the builds before wrote it. */
const entry = (said: {
  readonly id: string;
  readonly kind: "text" | "photo" | "post";
  /** Posted as JSON when it is a body. */
  readonly payload: string | object;
  readonly at?: number;
  readonly path?: string;
  readonly note?: string;
  readonly depth?: object;
}) => {
  const { at = now, payload, ...rest } = said;

  return Effect.map(
    Predicate.isString(payload) ? Effect.succeed(payload) : jsonOf(payload),
    (text) => ({ ...rest, attempts: 0, createdAt: iso(at), payload: text })
  );
};

const omelette = {
  name: "Omelette",
  quantity: 2,
  unit: "eggs",
  grams: 120,
  hidden: false,
  kcal: 180,
  proteinG: 13,
  carbG: 1,
  fatG: 14,
  fiberG: 0,
  alcoholG: 0,
};

const typed = (id: string, body: object = {}, at: number = now) =>
  entry({
    id,
    kind: "post",
    path: "/meals",
    payload: {
      eatenAt: iso(at),
      items: [omelette],
      requestId: id,
      ...body,
    },
    at,
  });

/** A phone whose last build left these waiting. */
const phoneWith = Effect.fnUntraced(function* (
  rows: readonly Effect.Effect<unknown, Schema.SchemaError>[]
) {
  yield* setClock;
  const phone = yield* makePhone;
  const queue = yield* Effect.all(rows, { concurrency: 1 }).pipe(
    Effect.flatMap(jsonOf)
  );
  yield* phone.store.set(QUEUE, queue);

  return {
    ...phone,
    queue,
    launch: legacyQueueLive(sam).pipe(Layer.provideMerge(phone.app())),
  };
});

const convert = LegacyQueue.use((queue) => queue.convert);
const lost = LegacyQueue.use((queue) => SubscriptionRef.get(queue.lost));
const waiting = LegacyQueue.use((queue) => SubscriptionRef.get(queue.waiting));
const day = Day.use((days) => days.get(monday));
const mealIds = Effect.map(day, ({ meals }) => Arr.map(meals, ({ id }) => id));
const readings = Effect.map(day, ({ reading }) =>
  Arr.map(reading, ({ aim, eatenAt, id, mealId }) => ({
    aim,
    eatenAt,
    id,
    mealId,
  }))
);

/** A meal the old server made, which the import brought over. */
const made = Effect.fnUntraced(function* (meal: Parameters<typeof logged>[0]) {
  const command = logged(meal);
  yield* Day.use((days) => days.send(command)).pipe(
    Effect.provideService(CurrentPerson, { personId: sam })
  );
  yield* eventually(
    GloupsApi.Client.use(({ DaySheet }) => DaySheet.get(command.day)).pipe(
      Effect.map((sheet) =>
        Arr.some(sheet?.meals ?? [], ({ id }) => id === command.mealId)
      )
    ),
    true
  );
});

/** Converts the queue, which hands these to the outbox and loses none. */
const convertsTo = Effect.fnUntraced(function* (ids: readonly string[]) {
  yield* convert;
  yield* Outbox.use(({ current }) => current).pipe(
    Effect.map(({ entries }) => Arr.map(entries, (one) => one.commandId)),
    answers(Arr.map(ids, (id) => `legacy.${id}`))
  );
  yield* lost.pipe(answers(0));
});

layer(Layer.merge(journal(), TestDevice.layer("ios")), { buildPerTest: true })(
  "the queue of an earlier build",
  (it) => {
    it.effect("is sent, each meal under the name the server knew it by", () =>
      Effect.gen(function* () {
        const uri = "file:///old-folder/Documents/pending/p-1.jpg";
        const { files, launch, store } = yield* phoneWith([
          entry({ id: "t-1", kind: "text", payload: "an apple" }),
          entry({
            id: "p-1",
            kind: "photo",
            payload: uri,
            at: now + 1,
            note: "half of it",
            depth: { distanceCm: 40, frameWidthCm: 30 },
          }),
          typed("m-1", { mealType: "breakfast", title: "Eggs" }),
        ]);
        files.set("file:///documents/pending/p-1.jpg", new Uint8Array([1]));

        yield* Effect.gen(function* () {
          yield* convert;
          yield* eventually(mealIds, ["m-1"]);
          yield* eventually(readings, [
            {
              id: "t-1",
              mealId: "t-1",
              eatenAt: now,
              aim: {
                _tag: "NewMeal",
                evidence: { _tag: "Words", text: "an apple", spoken: false },
              },
            },
            {
              id: "p-1",
              mealId: "p-1",
              eatenAt: now + 1,
              aim: {
                _tag: "NewMeal",
                evidence: {
                  _tag: "Photo",
                  key: "sam/p-1/0.jpg",
                  note: "half of it",
                  depth: { distanceCm: 40, frameWidthCm: 30 },
                },
              },
            },
          ]);
          yield* lost.pipe(answers(0));
        }).pipe(Effect.provide(launch));

        const { meals } = yield* day;
        expect(meals).toMatchObject([
          {
            eatenAt: now,
            mealType: "breakfast",
            source: "manual",
            title: "Eggs",
            items: [
              {
                name: "Omelette",
                portion: { quantity: 2, unit: "eggs", grams: 120, kcal: 180 },
              },
            ],
          },
        ]);
        yield* store.get(QUEUE).pipe(answers(undefined));
        // The outbox frees the photo once it was sent.
        expect(files.size).toBe(0);
      })
    );

    it.effect(
      "is sent though a food says nothing of what it does not know",
      () =>
        Effect.gen(function* () {
          const { launch } = yield* phoneWith([
            typed("m-1", {
              items: [
                {
                  name: "Omelette",
                  quantity: 2,
                  unit: "eggs",
                  kcal: 180,
                  proteinG: 13,
                  carbG: 1,
                  fatG: 14,
                },
              ],
            }),
          ]);
          const written = yield* convertsTo(["m-1"]).pipe(
            Effect.andThen(Outbox.use(({ current }) => current)),
            Effect.provide(launch)
          );
          expect(written.entries).toMatchObject([
            {
              draft: {
                write: {
                  items: [
                    {
                      hidden: false,
                      portion: { grams: null, fiberG: 0, alcoholG: 0 },
                    },
                  ],
                },
              },
            },
          ]);
        })
    );

    it.effect("is sent once, whatever happens after", () =>
      Effect.gen(function* () {
        const { launch, network, queue, store } = yield* phoneWith([
          typed("m-1"),
        ]);
        const run = convert.pipe(
          Effect.andThen(eventually(mealIds, ["m-1"])),
          Effect.provide(launch)
        );
        yield* run;
        yield* run;
        // Killed before the entry was taken off the list.
        yield* store.set(QUEUE, queue);
        yield* run;

        expect(
          Arr.filter(network.sent, (name) => name === "LogMeal")
        ).toHaveLength(1);
        yield* mealIds.pipe(answers(["m-1"]));
      })
    );

    it.effect(
      "skips what the server made of a first send whose answer was lost",
      () =>
        Effect.gen(function* () {
          // It kept the time of the send. The entry has that of the loss.
          yield* made({
            mealId: "i-1",
            eatenAt: now - 4000,
            source: "voice",
          });
          yield* made({
            mealId: "i-2",
            eatenAt: now - 60_000,
            source: "photo",
          });
          const { files, launch } = yield* phoneWith([
            entry({ id: "t-1", kind: "text", payload: "an apple" }),
            entry({ id: "p-1", kind: "photo", payload: "file:///x/p-1.jpg" }),
          ]);
          files.set("file:///documents/pending/p-1.jpg", new Uint8Array([1]));
          yield* convertsTo([]).pipe(Effect.provide(launch));
          expect(files.size).toBe(0);
        })
    );

    it.effect("skips one sent just before midnight, and lost after", () =>
      Effect.gen(function* () {
        const timeZone = yield* phoneZone;
        const midnight = dayWindow(date, timeZone).start;
        yield* made({
          day: dayOf(sam, "2026-12-20"),
          mealId: "i-1",
          eatenAt: midnight - 1000,
          source: "text",
        });
        const { launch } = yield* phoneWith([
          entry({
            id: "t-1",
            kind: "text",
            payload: "an apple",
            at: midnight + 1000,
          }),
        ]);
        yield* convertsTo([]).pipe(Effect.provide(launch));
      })
    );

    it.effect("skips one whose replay was lost, or that was typed in", () =>
      Effect.gen(function* () {
        yield* made({ mealId: "i-1", source: "text" });
        yield* made({ mealId: "i-2", title: "Eggs" });
        const { launch } = yield* phoneWith([
          entry({ id: "t-1", kind: "text", payload: "an apple" }),
          typed("m-1", { title: "Eggs" }),
        ]);
        yield* convertsTo([]).pipe(Effect.provide(launch));
      })
    );

    it.effect("sends one that only looks like a meal of the server", () =>
      Effect.gen(function* () {
        yield* made({
          mealId: "earlier",
          eatenAt: now - 6 * 60_000,
          source: "photo",
        });
        yield* made({ mealId: "later", eatenAt: now + 1, source: "photo" });
        yield* made({ mealId: "typed", eatenAt: now - 1000 });
        yield* made({
          mealId: "other",
          eatenAt: now - 1000,
          source: "photo",
        });
        const { files, launch } = yield* phoneWith([
          entry({ id: "t-1", kind: "text", payload: "an apple" }),
          // One meal of the server is the answer of one of these, not of both.
          entry({ id: "p-1", kind: "photo", payload: "file:///x/p-1.jpg" }),
          entry({ id: "p-2", kind: "photo", payload: "file:///x/p-2.jpg" }),
          typed("m-1", { title: "Eggs" }, now - 1000),
        ]);
        files.set("file:///documents/pending/p-2.jpg", new Uint8Array([1]));
        yield* convertsTo(["t-1", "p-2", "m-1"]).pipe(Effect.provide(launch));
      })
    );

    it.effect("sends two eaten together, though the first lands at once", () =>
      Effect.gen(function* () {
        const context =
          yield* Effect.context<Layer.Success<ReturnType<typeof journal>>>();
        const { app } = yield* phoneWith([
          entry({ id: "t-1", kind: "text", payload: "an apple", at: now - 1 }),
          entry({ id: "t-2", kind: "text", payload: "a pear" }),
        ]);
        const quick = Layer.effect(
          Outbox,
          Outbox.useSync((outbox) =>
            Outbox.of({
              ...outbox,
              add: (draft, commandId) =>
                Effect.andThen(
                  outbox.add(draft, commandId),
                  made({
                    mealId: "t-1",
                    eatenAt: now - 1,
                    source: "text",
                  }).pipe(Effect.orDie, Effect.provideContext(context))
                ),
            })
          )
        );
        yield* convertsTo(["t-1", "t-2"]).pipe(
          Effect.provide(
            legacyQueueLive(sam).pipe(
              Layer.provide(quick),
              Layer.provideMerge(app())
            )
          )
        );
      })
    );

    it.effect("keeps two meals typed in for the same noon", () =>
      Effect.gen(function* () {
        const { launch } = yield* phoneWith([
          typed("m-1", { title: "Eggs" }),
          typed("m-2", { title: "Toast" }),
        ]);
        yield* convert.pipe(
          Effect.andThen(eventually(mealIds, ["m-1", "m-2"])),
          Effect.provide(launch)
        );
      })
    );

    it.effect("waits for the network, and says how many meals do", () =>
      Effect.gen(function* () {
        const { launch, network, store } = yield* phoneWith([
          typed("m-1", { title: "Eggs" }),
          typed("m-2", { title: "Toast" }),
        ]);
        yield* Effect.gen(function* () {
          network.up = false;
          yield* waiting.pipe(answers(2));
          yield* convert;
          yield* waiting.pipe(answers(2));
          const before = yield* store.get(QUEUE);
          expect(before).toContain("m-1");

          network.up = true;
          network.breaks = true;
          yield* convert;
          yield* store.get(QUEUE).pipe(answers(before));

          network.breaks = false;
          yield* convert;
          yield* waiting.pipe(answers(0));
          yield* eventually(mealIds, ["m-1", "m-2"]);
          yield* store.get(QUEUE).pipe(answers(undefined));
        }).pipe(Effect.provide(launch));
      })
    );

    it.effect("says how many it could not send, until that was read", () =>
      Effect.gen(function* () {
        const { files, launch, store } = yield* phoneWith([
          entry({
            id: "r-1",
            kind: "post",
            path: "/meals/m-9/repeat",
            payload: { mealType: "lunch", requestId: "r-1" },
          }),
          entry({
            id: "c-1",
            kind: "post",
            path: "/catalog/log",
            payload: { barcode: "3017620422003", grams: 15 },
          }),
          entry({
            id: "p-1",
            kind: "photo",
            payload: "file:///x/p-1.jpg",
            at: now - 8 * DAY_MS,
          }),
          typed("m-1", { items: [] }),
          Effect.succeed({ unknown: true }),
          typed("m-2"),
        ]);
        files.set("file:///documents/pending/p-1.jpg", new Uint8Array([1]));
        yield* Effect.gen(function* () {
          yield* convert;
          yield* eventually(mealIds, ["m-2"]);
          yield* lost.pipe(answers(5));
        }).pipe(Effect.provide(launch));
        expect(files.size).toBe(0);

        yield* Effect.gen(function* () {
          yield* lost.pipe(answers(5));
          yield* LegacyQueue.use((queue) => queue.acknowledge);
          yield* lost.pipe(answers(0));
        }).pipe(Effect.provide(launch));
        yield* lost.pipe(answers(0), Effect.provide(launch));
        yield* store.get(QUEUE).pipe(answers(undefined));
      })
    );

    it.effect("gives a photo the oldest builds kept in the list its file", () =>
      Effect.gen(function* () {
        const { files, launch, network } = yield* phoneWith([
          entry({
            id: "p-1",
            kind: "photo",
            payload: Base64.encode(new Uint8Array([1, 2, 3])),
          }),
          entry({ id: "p-2", kind: "photo", payload: "%%%" }),
        ]);
        yield* Effect.gen(function* () {
          yield* convert;
          yield* lost.pipe(answers(1));
          yield* eventually(
            Effect.map(readings, (all) => Arr.map(all, ({ id }) => id)),
            ["p-1"]
          );
        }).pipe(Effect.provide(launch));
        expect([
          files.size,
          network.sent.includes("AskEstimate"),
        ]).toStrictEqual([0, true]);
      })
    );

    it.effect("starts over from a list nobody can read, and says so", () =>
      Effect.gen(function* () {
        const { launch, store } = yield* phoneWith([]);
        yield* store.set(QUEUE, "[{");
        yield* store.set("gloups.day", "{}");
        yield* convert.pipe(
          Effect.andThen(lost),
          answers(1),
          Effect.provide(launch)
        );
        yield* store.get(QUEUE).pipe(answers(undefined));
        yield* store.get("gloups.day").pipe(answers(undefined));
        yield* TestClock.adjust("1 second");
      })
    );
  }
);
