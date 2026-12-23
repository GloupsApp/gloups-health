// What our services make of native's answers. The calls themselves are held to
// the vendors' in `native-contract.test.ts`.
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Stream from "effect/Stream";

import * as Files from "../src/native/services/Files.ts";
import * as HealthStore from "../src/native/services/HealthStore.ts";
import * as KeepAwake from "../src/native/services/KeepAwake.ts";
import * as Notifications from "../src/native/services/Notifications.ts";
import * as Photos from "../src/native/services/Photos.ts";
import * as Purchases from "../src/native/services/Purchases.ts";
import * as SignInSheets from "../src/native/services/SignInSheets.ts";
import * as Sqlite from "../src/native/services/Sqlite.ts";
import * as Storage from "../src/native/services/Storage.ts";
import * as TestSqlite from "../src/native/services/testing/Sqlite.ts";
import * as Widget from "../src/native/services/Widget.ts";
import {
  type Answers,
  type Call,
  callsOf,
  device,
  phone,
  phoneTime,
} from "./native/vendor.ts";

const later =
  <A>(value: A) =>
  (): Promise<A> =>
    Promise.resolve(value);

const refuse = (code: string) => () =>
  Promise.reject(Object.assign(new Error("refused"), { code }));

const tagOf = ({ _tag: tag }: { readonly _tag: string }) => tag;

const named = (calls: readonly Call[]) => Arr.map(calls, ([name]) => name);

describe("storage", () => {
  it.effect("reads what an earlier build wrote, and nothing as nothing", () => {
    phone({
      os: "ios",
      has: {
        "RNAsyncStorage.legacy_multiGet": (keys: unknown) =>
          Promise.resolve(
            Arr.map(keys as string[], (key) => [
              key,
              key === "gloups.reminders" ? "on" : null,
            ])
          ),
      },
    });

    return Effect.gen(function* () {
      const storage = yield* KeyValueStore.KeyValueStore;

      expect([
        yield* storage.get("gloups.reminders"),
        yield* storage.get("gloups.other"),
      ]).toStrictEqual(["on", undefined]);
    }).pipe(Effect.provide([Storage.layer, device]));
  });

  it.effect("says which call the phone refused", () => {
    phone({
      os: "ios",
      has: { "RNAsyncStorage.legacy_multiSet": refuse("AsyncStorageError") },
    });

    return Effect.gen(function* () {
      const storage = yield* KeyValueStore.KeyValueStore;
      const error = yield* Effect.flip(storage.set("gloups.reminders", "on"));

      expect(error).toMatchObject({
        _tag: "KeyValueStoreError",
        method: "set",
      });
    }).pipe(Effect.provide([Storage.layer, device]));
  });
});

const withDatabase = <A, E>(
  use: (database: Sqlite.Database) => Effect.Effect<A, E>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* fs.makeTempDirectoryScoped();

    return yield* Effect.gen(function* () {
      const sqlite = yield* Sqlite.Sqlite;
      const database = yield* sqlite.open("catalog-fr.db");
      yield* database.run("create table product (code text, n int)");

      return yield* use(database);
    }).pipe(Effect.scoped, Effect.provide(TestSqlite.layerTest(directory)));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

describe("SQLite", () => {
  const insert = "insert into product values (?, ?)";
  const all = "select code, n from product order by code";

  it.effect("answers rows by column name", () =>
    withDatabase((database) =>
      Effect.gen(function* () {
        yield* database.runEach(insert, [
          ["a", 1],
          ["b", null],
          ["c", 3],
        ]);

        expect([
          yield* database.all(all),
          yield* database.all("select n from product where code = ?", "c"),
          yield* database.all("select n from product where code = ?", "z"),
        ]).toStrictEqual([
          [
            { code: "a", n: 1 },
            { code: "b", n: null },
            { code: "c", n: 3 },
          ],
          [{ n: 3 }],
          [],
        ]);
      })
    )
  );

  it.effect("names the statement SQLite refused", () =>
    withDatabase((database) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(database.all("select * from nowhere"));

        expect(error).toMatchObject({
          _tag: "NativeError",
          method: "prepare",
          module: "ExpoSQLite",
        });
      })
    )
  );

  it.effect("keeps a whole transaction, or none of it", () =>
    withDatabase((database) =>
      Effect.gen(function* () {
        yield* database.transaction((own) => own.run(insert, "kept", 1));
        const failure = yield* Effect.flip(
          database.transaction((own) =>
            Effect.andThen(own.run(insert, "failed", 2), Effect.fail("no"))
          )
        );
        const written = yield* Deferred.make<void>();
        const fiber = yield* Effect.forkChild(
          database.transaction((own) =>
            own
              .run(insert, "interrupted", 3)
              .pipe(
                Effect.andThen(Deferred.succeed(written, undefined)),
                Effect.andThen(Effect.never)
              )
          )
        );
        yield* Deferred.await(written);
        yield* Fiber.interrupt(fiber);

        expect([failure, yield* database.all(all)]).toStrictEqual([
          "no",
          [{ code: "kept", n: 1 }],
        ]);
      })
    )
  );
});

/** A download native reports on, and ends as `end` says. */
const downloading = (end: () => Promise<unknown>): Answers => {
  let tell: ((event: unknown) => void) | undefined;
  const progress = (id: string, bytes: number, total: number) =>
    tell?.({
      data: { totalBytesExpectedToWrite: total, totalBytesWritten: bytes },
      uuid: id,
    });

  return {
    "ExpoCrypto.randomUUID": () => "ours",
    "ExponentFileSystem.addListener": (_: unknown, listener: unknown) => {
      tell = listener as (event: unknown) => void;

      return { remove: () => {} };
    },
    "ExponentFileSystem.downloadResumableStartAsync": () => {
      progress("ours", 10, -1);
      progress("another", 99, 100);
      progress("ours", 20, 20);

      return end();
    },
  };
};

describe("files", () => {
  const request = {
    headers: {},
    to: "file:///documents/SQLite/catalog.part",
    url: "https://api.gloups.app/catalog.sqlite",
  };

  it.effect("tells how far its own download is, then ends", () => {
    phone({ os: "ios", has: downloading(later({ status: 200 })) });

    return Effect.gen(function* () {
      const files = yield* Files.Files;

      const found = yield* Stream.runCollect(files.download(request));

      expect(found).toStrictEqual([
        { bytes: 10, total: null },
        { bytes: 20, total: 20 },
      ]);
    }).pipe(Effect.provide([Files.layer, device]));
  });

  it.effect("keeps nothing of a page that refuses", () => {
    phone({ os: "android", has: downloading(later({ status: 503 })) });

    return Effect.gen(function* () {
      const files = yield* Files.Files;
      const calls = yield* callsOf(
        Effect.gen(function* () {
          const error = yield* files
            .download(request)
            .pipe(Stream.runDrain, Effect.flip);

          expect(error).toMatchObject({ _tag: "DownloadRefused", status: 503 });
        })
      );

      expect(calls).toContainEqual([
        "ExponentFileSystem.deleteAsync",
        request.to,
        { idempotent: true },
      ]);
    }).pipe(Effect.provide([Files.layer, device]));
  });

  it.effect("stops native, and keeps nothing, when it is interrupted", () => {
    phone({
      os: "ios",
      has: downloading(() => Effect.runPromise(Effect.never)),
    });

    return Effect.gen(function* () {
      const files = yield* Files.Files;
      const calls = yield* callsOf(
        files.download(request).pipe(Stream.take(2), Stream.runDrain)
      );

      expect(named(calls)).toStrictEqual([
        "ExpoCrypto.randomUUID",
        "ExponentFileSystem.addListener",
        "ExponentFileSystem.downloadResumableStartAsync",
        "ExponentFileSystem.networkTaskCancelAsync",
        "ExponentFileSystem.deleteAsync",
      ]);
    }).pipe(Effect.provide([Files.layer, device]));
  });

  it.effect("reads bytes, and adds a folder's last slash once", () => {
    phone({
      os: "ios",
      has: {
        "ExponentFileSystem.cacheDirectory": "file:///cache/",
        "ExponentFileSystem.readAsStringAsync": later("AQID"),
      },
    });

    return Effect.gen(function* () {
      const files = yield* Files.Files;

      expect([
        yield* files.read("file:///a.jpg"),
        yield* files.cache,
        yield* files.documents,
      ]).toStrictEqual([
        new Uint8Array([1, 2, 3]),
        "file:///cache/",
        "file:///documents/",
      ]);
    }).pipe(Effect.provide([Files.layer, device]));
  });

  it.effect("a test's phone keeps, moves and removes them", () => {
    const entries = new Map<string, Uint8Array>();

    return Effect.gen(function* () {
      const files = yield* Files.Files;
      const pending = `${yield* files.documents}pending/`;
      yield* files.write(`${pending}a.jpg`, new Uint8Array([1]));
      yield* files.move(`${pending}a.jpg`, `${pending}b.jpg`);
      const gone = yield* Effect.flip(files.read(`${pending}a.jpg`));
      const moved = yield* files.read(`${pending}b.jpg`);
      yield* files.remove(pending);

      expect([tagOf(gone), moved, entries.size]).toStrictEqual([
        "NativeError",
        new Uint8Array([1]),
        0,
      ]);
    }).pipe(Effect.provide(Files.layerTest({ entries })));
  });
});

describe("photos", () => {
  it.effect("answers the picture picked, and nothing when it is closed", () => {
    const answers = [
      { assets: [{ uri: "file:///picked.jpg" }], canceled: false },
      { assets: null, canceled: true },
    ];
    phone({
      os: "ios",
      has: {
        "ExponentImagePicker.launchImageLibraryAsync": () =>
          Promise.resolve(answers.shift()),
      },
    });

    return Effect.gen(function* () {
      const photos = yield* Photos.Photos;

      expect([yield* photos.pick, yield* photos.pick]).toStrictEqual([
        "file:///picked.jpg",
        null,
      ]);
    }).pipe(Effect.provide([Photos.layer, device]));
  });

  it.effect("does not enlarge a small picture", () => {
    const resized: unknown[] = [];
    const image = {
      height: 600,
      release: () => {},
      saveAsync: later({ uri: "file:///cache/same.jpg" }),
      width: 800,
    };
    phone({
      os: "ios",
      has: {
        "ExpoImageManipulator.manipulate": () => ({
          release: () => {},
          renderAsync: later(image),
          resize: (size: unknown) => resized.push(size),
        }),
      },
    });

    return Effect.gen(function* () {
      const photos = yield* Photos.Photos;

      expect([
        yield* photos.shrink("file:///small.jpg"),
        resized,
      ]).toStrictEqual(["file:///cache/same.jpg", []]);
    }).pipe(Effect.provide([Photos.layer, device]));
  });
});

describe("permissions", () => {
  it.effect(
    "tells a refusal the system can ask again from one it cannot",
    () => {
      const answers = [
        { canAskAgain: true, granted: true },
        { canAskAgain: true, granted: false },
        { canAskAgain: false, granted: false },
      ];
      phone({
        os: "android",
        has: {
          "ExpoNotificationPermissionsModule.getPermissionsAsync": () =>
            Promise.resolve(answers.shift()),
        },
      });

      return Effect.gen(function* () {
        const { permission } = yield* Notifications.Notifications;

        expect([
          yield* permission,
          yield* permission,
          yield* permission,
        ]).toStrictEqual(["granted", "askable", "blocked"]);
      }).pipe(Effect.provide([Notifications.layer, device]));
    }
  );
});

const tap = (content: object) => ({
  notification: { request: { content } },
});

/** Native keeps the last tap, and calls the listener once it is kept. */
const taps = (launchedBy: object | null) => {
  let last = launchedBy;
  let listener: (() => void) | undefined;

  return {
    has: {
      "ExpoNotificationsEmitter.addListener": (_: unknown, next: unknown) => {
        listener = next as () => void;

        return { remove: () => {} };
      },
      "ExpoNotificationsEmitter.clearLastNotificationResponse": () => {
        last = null;
      },
      "ExpoNotificationsEmitter.getLastNotificationResponse": () => last,
    } satisfies Answers,
    send: (response: object) => {
      last = response;
      listener?.();
    },
  };
};

describe("reminders", () => {
  for (const [os, data] of [
    ["ios", (href: string) => ({ data: { href } })],
    ["android", (href: string) => ({ dataString: `{"href":"${href}"}` })],
  ] as const) {
    it.effect(`tells each tap once, on ${os}`, () => {
      const native = taps(tap(data("/courses")));
      phone({ os, has: native.has });

      return Effect.gen(function* () {
        const { opened } = yield* Notifications.Notifications;
        const hrefs: string[] = [];
        const heard = yield* Deferred.make<void>();
        const fiber = yield* Effect.forkChild(
          opened.pipe(
            Stream.runForEach((href) => {
              hrefs.push(href);

              return Deferred.succeed(heard, undefined);
            })
          )
        );
        yield* Deferred.await(heard);
        native.send(tap({ data: null }));
        native.send(tap(data("/camera")));
        yield* Effect.yieldNow;
        yield* Fiber.interrupt(fiber);

        // Someone who listens later is not told again.
        const again = yield* opened.pipe(
          Stream.interruptWhen(Effect.yieldNow),
          Stream.runCollect
        );

        expect([hrefs, again]).toStrictEqual([["/courses", "/camera"], []]);
      }).pipe(Effect.provide([Notifications.layer, device]));
    });
  }
});

const sample = (day: number, hour: number, kg: number) => ({
  quantity: kg,
  startDate: phoneTime({ day, hour, minute: 30 }),
});
const total = (day: number, quantity: number) => ({
  startDate: phoneTime({ day }),
  sumQuantity: { quantity },
});
describe("Health", () => {
  const body = {
    "CharacteristicTypeModule.getBiologicalSexAsync": later(2),
    "CharacteristicTypeModule.getDateOfBirthAsync": refuse("denied"),
    "QuantityTypeModule.queryQuantitySamples": (type: unknown) =>
      Promise.resolve(
        type === "HKQuantityTypeIdentifierHeight"
          ? [{ quantity: 181.6, startDate: phoneTime({ day: 1 }) }]
          : []
      ),
  };

  it.effect("reads each part of the body for itself", () => {
    phone({ os: "ios", has: body });

    return Effect.gen(function* () {
      const health = yield* HealthStore.HealthStore;

      const found = yield* health.readBody;

      expect(found).toStrictEqual({
        birthYear: null,
        heightCm: 182,
        sex: "male",
        weightKg: null,
      });
    }).pipe(Effect.provide([HealthStore.layer, device]));
  });

  it.effect("is never there on Android, and asks nothing", () => {
    phone({ os: "android" });

    return Effect.gen(function* () {
      const health = yield* HealthStore.HealthStore;

      const calls = yield* callsOf(health.isAvailable);
      const available = yield* health.isAvailable;

      expect([calls, available]).toStrictEqual([[], false]);
    }).pipe(Effect.provide([HealthStore.layer, device]));
  });

  it.effect("keeps the last weigh-in of each day, oldest day first", () => {
    phone({
      os: "ios",
      has: {
        "QuantityTypeModule.queryQuantitySamples": later([
          sample(8, 7, 72.4),
          sample(8, 21, 73.06),
          sample(9, 7, 72.2),
        ]),
      },
    });

    return Effect.gen(function* () {
      const health = yield* HealthStore.HealthStore;

      const found = yield* health.readWeights(0);

      expect(found).toStrictEqual([
        { at: phoneTime({ day: 8, hour: 21, minute: 30 }).getTime(), kg: 73.1 },
        { at: phoneTime({ day: 9, hour: 7, minute: 30 }).getTime(), kg: 72.2 },
      ]);
    }).pipe(Effect.provide([HealthStore.layer, device]));
  });

  it.effect("joins a day's energy and steps, and skips an empty day", () => {
    phone({
      os: "ios",
      has: {
        "QuantityTypeModule.queryStatisticsCollectionForQuantity": (
          type: unknown
        ) =>
          Promise.resolve(
            type === "HKQuantityTypeIdentifierStepCount"
              ? [total(8, 0), total(9, 4200.4)]
              : [
                  total(10, 310.6),
                  total(9, 280.2),
                  { startDate: phoneTime({ day: 11 }) },
                ]
          ),
      },
    });

    return Effect.gen(function* () {
      const health = yield* HealthStore.HealthStore;

      const found = yield* health.readActivity(0);

      expect(found).toStrictEqual([
        { activeKcal: 280, date: "2026-12-09", steps: 4200 },
        { activeKcal: 311, date: "2026-12-10", steps: 0 },
      ]);
    }).pipe(Effect.provide([HealthStore.layer, device]));
  });

  it.effect("writes only what a meal holds, over what it wrote before", () => {
    phone({ os: "ios" });

    return Effect.gen(function* () {
      const health = yield* HealthStore.HealthStore;
      const calls = yield* callsOf(
        health.writeMeal({
          carbG: 0,
          eatenAt: 0,
          fatG: 0,
          id: "meal-1",
          kcal: 90,
          proteinG: 20,
        })
      );

      expect(Arr.map(calls, ([name, type]) => [name, type])).toStrictEqual([
        [
          "CoreModule.deleteObjects",
          "HKQuantityTypeIdentifierDietaryEnergyConsumed",
        ],
        ["CoreModule.deleteObjects", "HKQuantityTypeIdentifierDietaryProtein"],
        [
          "CoreModule.deleteObjects",
          "HKQuantityTypeIdentifierDietaryCarbohydrates",
        ],
        ["CoreModule.deleteObjects", "HKQuantityTypeIdentifierDietaryFatTotal"],
        [
          "QuantityTypeModule.saveQuantitySample",
          "HKQuantityTypeIdentifierDietaryEnergyConsumed",
        ],
        [
          "QuantityTypeModule.saveQuantitySample",
          "HKQuantityTypeIdentifierDietaryProtein",
        ],
      ]);
    }).pipe(Effect.provide([HealthStore.layer, device]));
  });
});

const monthly = {
  identifier: "$rc_monthly",
  presentedOfferingContext: null,
  product: { priceString: "4,99 €" },
};

const store = (overrides: Answers = {}): Answers => ({
  "RNPurchases.getOfferings": later({ current: { monthly } }),
  "RNPurchases.isConfigured": later(true),
  ...overrides,
});

const buying = (given: Answers) => {
  phone({ os: "ios", has: given });

  return Effect.gen(function* () {
    const purchases = yield* Purchases.Purchases;
    yield* purchases.signIn("person-1");

    return yield* Effect.flip(purchases.buyMonthly);
  }).pipe(Effect.provide([Purchases.layer, device]));
};

describe("subscription", () => {
  it.effect("tells a purchase the person backed out of from a failure", () =>
    Effect.gen(function* () {
      const cancelled = yield* buying(
        store({ "RNPurchases.purchasePackage": refuse("1") })
      );
      const failed = yield* buying(
        store({ "RNPurchases.purchasePackage": refuse("2") })
      );

      expect([tagOf(cancelled), tagOf(failed)]).toStrictEqual([
        "PurchaseCancelled",
        "NativeError",
      ]);
    })
  );

  it.effect("says when the store offers nothing", () =>
    Effect.gen(function* () {
      const error = yield* buying(
        store({ "RNPurchases.getOfferings": later({ current: null }) })
      );

      expect(tagOf(error)).toBe("PurchasesUnavailable");
    })
  );

  it.effect("sells nothing until the store knows who buys", () => {
    let online = false;
    phone({
      os: "ios",
      has: store({
        "RNPurchases.logIn": () =>
          online ? Promise.resolve() : refuse("10")(),
      }),
    });

    return Effect.gen(function* () {
      const purchases = yield* Purchases.Purchases;
      const nobody = yield* Effect.flip(purchases.monthlyPrice);
      const offline = yield* Effect.flip(purchases.signIn("person-1"));
      const refused = yield* purchases.buyMonthly.pipe(Effect.flip, callsOf);
      online = true;
      const bought = yield* callsOf(purchases.buyMonthly);
      yield* purchases.signOut;
      const left = yield* Effect.flip(purchases.buyMonthly);

      expect([tagOf(nobody), tagOf(offline), tagOf(left)]).toStrictEqual([
        "PurchasesUnavailable",
        "NativeError",
        "PurchasesUnavailable",
      ]);
      expect(named(refused)).not.toContain("RNPurchases.purchasePackage");
      expect(bought).toContainEqual(["RNPurchases.logIn", "person-1"]);
      expect(named(bought)).toContain("RNPurchases.purchasePackage");
    }).pipe(Effect.provide([Purchases.layer, device]));
  });
});

const sheets = (answers: Answers): Answers => ({
  "ExpoAppleAuthentication.requestAsync": later({ identityToken: null }),
  "ExpoCrypto.digestStringAsync": later("a-hash"),
  "ExpoCrypto.randomUUID": () => "a-nonce",
  "RNGoogleSignin.getConstants": () => ({ SIGN_IN_CANCELLED: "12501" }),
  "RNGoogleSignin.signIn": later({ idToken: null }),
  ...answers,
});

const answers = (given: Answers) => {
  phone({ os: "ios", has: sheets(given) });

  return Effect.gen(function* () {
    const signIn = yield* SignInSheets.SignInSheets;
    const apple = yield* Effect.flip(signIn.apple);
    const google = yield* Effect.flip(signIn.google);

    return [tagOf(apple), tagOf(google)];
  }).pipe(Effect.provide([SignInSheets.layer, device]));
};

describe("sign-in sheets", () => {
  it.effect("tells a sheet that was closed from one that failed", () =>
    Effect.gen(function* () {
      expect([
        yield* answers({
          "ExpoAppleAuthentication.requestAsync": refuse(
            "ERR_REQUEST_CANCELED"
          ),
          "RNGoogleSignin.signIn": refuse("12501"),
        }),
        yield* answers({
          "ExpoAppleAuthentication.requestAsync": refuse("ERR_REQUEST_FAILED"),
          "RNGoogleSignin.signIn": refuse("7"),
        }),
        yield* answers({}),
      ]).toStrictEqual([
        ["SignInCancelled", "SignInCancelled"],
        ["NativeError", "NativeError"],
        ["NativeError", "NativeError"],
      ]);
    })
  );

  it.effect("gives the server the nonce, and Apple its hash", () => {
    phone({
      os: "ios",
      has: sheets({
        "ExpoAppleAuthentication.requestAsync": later({
          identityToken: "a-token",
        }),
      }),
    });

    return Effect.gen(function* () {
      const { apple } = yield* SignInSheets.SignInSheets;
      const calls = yield* callsOf(apple);

      const found = yield* apple;

      expect(found).toStrictEqual({
        nonce: "a-nonce",
        token: "a-token",
      });
      expect(calls).toContainEqual([
        "ExpoAppleAuthentication.requestAsync",
        { nonce: "a-hash", requestedOperation: 1, requestedScopes: [1] },
      ]);
    }).pipe(Effect.provide([SignInSheets.layer, device]));
  });
});

describe("widget", () => {
  const day = {
    bonus: 0,
    budget: 2000,
    date: "2026-12-10",
    eaten: 1200,
    moved: 0,
    remaining: 800,
    usual: 0,
  };

  it.effect("is not drawn again for the same day, until it is emptied", () => {
    phone({ os: "ios" });

    return Effect.gen(function* () {
      const widget = yield* Widget.Widget;
      const calls = yield* callsOf(
        Effect.gen(function* () {
          yield* widget.showDay(day);
          yield* widget.showDay(day);
          yield* widget.clearDay;
          yield* widget.showDay(day);
        })
      );

      expect(named(calls)).toStrictEqual([
        "ExtensionStorage.setString",
        "ExtensionStorage.reloadWidget",
        "ExtensionStorage.remove",
        "ExtensionStorage.reloadWidget",
        "ExtensionStorage.setString",
        "ExtensionStorage.reloadWidget",
      ]);
    }).pipe(Effect.provide([Widget.layer, device]));
  });
});

it.effect("two holders keep the screen on until both have left", () => {
  const tags = ["first", "second"];
  phone({
    os: "ios",
    has: { "ExpoCrypto.randomUUID": () => tags.shift() },
  });

  return Effect.gen(function* () {
    const { hold } = yield* KeepAwake.KeepAwake;
    const calls = yield* callsOf(
      hold.pipe(Effect.andThen(Effect.scoped(hold)), Effect.scoped)
    );

    expect(
      Arr.filter(calls, ([name]) => name !== "ExpoCrypto.randomUUID")
    ).toStrictEqual([
      ["ExpoKeepAwake.activate", "first"],
      ["ExpoKeepAwake.activate", "second"],
      ["ExpoKeepAwake.deactivate", "second"],
      ["ExpoKeepAwake.deactivate", "first"],
    ]);
  }).pipe(Effect.provide([KeepAwake.layer, device]));
});
