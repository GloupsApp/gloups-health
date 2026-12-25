// Our Layers call native modules themselves, because a vendor's JavaScript
// brings React with it. Each test runs that JavaScript as the app before used
// it, then our Layer, and expects the same calls. A vendor's upgrade that
// changes one fails here.
import type * as WidgetVendor from "@bacons/apple-targets";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { settled } from "@gloups/domain/testing/turns";
import type * as HealthVendor from "@kingstinct/react-native-healthkit";
import type * as AsyncStorageVendor from "@react-native-async-storage/async-storage";
import type * as GoogleVendor from "@react-native-google-signin/google-signin";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import type * as AppleVendor from "expo-apple-authentication";
import type * as CryptoVendor from "expo-crypto";
import type * as FileSystemVendor from "expo-file-system/legacy";
import type * as HapticsVendor from "expo-haptics";
import type * as ImageManipulatorVendor from "expo-image-manipulator";
import type * as ImagePickerVendor from "expo-image-picker";
import type * as KeepAwakeVendor from "expo-keep-awake";
import type * as LocalizationVendor from "expo-localization";
import type * as NotificationsVendor from "expo-notifications";
import type * as SecureStoreVendor from "expo-secure-store";
import type * as SqliteVendor from "expo-sqlite";
import type * as SystemUiVendor from "expo-system-ui";
import type * as PurchasesVendor from "react-native-purchases";

import app from "../app.json" with { type: "json" };
import * as Files from "../src/native/services/Files.ts";
import * as Haptics from "../src/native/services/Haptics.ts";
import * as HealthStore from "../src/native/services/HealthStore.ts";
import * as KeepAwake from "../src/native/services/KeepAwake.ts";
import * as Locales from "../src/native/services/Locales.ts";
import * as Notifications from "../src/native/services/Notifications.ts";
import * as Photos from "../src/native/services/Photos.ts";
import * as Purchases from "../src/native/services/Purchases.ts";
import * as SecureStore from "../src/native/services/SecureStore.ts";
import * as SignInSheets from "../src/native/services/SignInSheets.ts";
import * as Sqlite from "../src/native/services/Sqlite.ts";
import * as Storage from "../src/native/services/Storage.ts";
import * as SystemBackground from "../src/native/services/SystemBackground.ts";
import { expoSqlite } from "../src/native/services/testing/Sqlite.ts";
import * as Widget from "../src/native/services/Widget.ts";
import {
  type Answers,
  type Call,
  callsOf,
  device,
  phone,
  phoneTime,
  recorded,
  vendor,
} from "./native/vendor.ts";

const PLATFORMS = ["ios", "android"] as const;

const NOW = phoneTime({ day: 20, hour: 12 }).getTime();

/** Each of a vendor's calls, once the one before has ended. */
const inTurn = (...steps: readonly (() => unknown)[]) =>
  Effect.forEach(
    steps,
    (step) => Effect.promise(() => Promise.resolve(step())),
    { concurrency: 1 }
  );

/** Expects `ours` to ask of native what `theirs` does, and that it asks. */
const expectSameCalls = Effect.fnUntraced(function* <E, E2>(
  theirs: Effect.Effect<unknown, E>,
  ours: Effect.Effect<unknown, E2>
) {
  yield* TestClock.setTime(NOW);
  const expected = yield* callsOf(theirs);
  const calls = yield* callsOf(ours.pipe(Effect.provide(device)));

  // The ids the vendors make up in JavaScript, we ask of native.
  const ownIds = Arr.some(expected, ([name]) => name === UUID);

  expect(expected).not.toStrictEqual([]);
  expect(Arr.filter(calls, ([name]) => ownIds || name !== UUID)).toStrictEqual(
    expected
  );
});

const UUID = "ExpoCrypto.randomUUID";

const ANSWER = "ExpoNotificationsHandlerModule.handleNotificationAsync";

const ids: Answers = { [UUID]: () => "a-uuid" };

const notYet = () => Promise.resolve({ canAskAgain: true, granted: false });

for (const os of PLATFORMS) {
  describe(os, () => {
    it.effect("storage", () => {
      phone({
        os,
        has: { "RNAsyncStorage.legacy_multiGet": () => Promise.resolve([]) },
      });
      const { default: AsyncStorage } = vendor<typeof AsyncStorageVendor>(
        "@react-native-async-storage/async-storage/lib/module/index.js"
      );

      return expectSameCalls(
        inTurn(
          () => AsyncStorage.getItem("gloups.reminders"),
          () => AsyncStorage.setItem("gloups.reminders", "on"),
          () => AsyncStorage.removeItem("gloups.reminders"),
          () => AsyncStorage.getAllKeys(),
          () => AsyncStorage.clear()
        ),
        Effect.gen(function* () {
          const storage = yield* KeyValueStore.KeyValueStore;
          yield* storage.get("gloups.reminders");
          yield* storage.set("gloups.reminders", "on");
          yield* storage.remove("gloups.reminders");
          yield* storage.keys;
          yield* storage.clear;
        }).pipe(Effect.provide(Storage.layer))
      );
    });

    it.effect("secure store", () => {
      phone({ os });
      const Vendor = vendor<typeof SecureStoreVendor>(
        "expo-secure-store/build/SecureStore.js"
      );

      return expectSameCalls(
        inTurn(
          () => Vendor.getItemAsync("gloups.session"),
          () => Vendor.setItemAsync("gloups.session", "a-session"),
          () => Vendor.deleteItemAsync("gloups.session")
        ),
        Effect.gen(function* () {
          const store = yield* SecureStore.SecureStore;
          yield* store.get("gloups.session");
          yield* store.set("gloups.session", "a-session");
          yield* store.remove("gloups.session");
        }).pipe(Effect.provide(SecureStore.layer))
      );
    });

    it.effect("SQLite", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* fs.makeTempDirectoryScoped();
        const native = expoSqlite(directory);
        phone({
          os,
          has: {
            "ExpoSQLite.defaultDatabaseDirectory":
              native.defaultDatabaseDirectory,
            "ExpoSQLite.NativeDatabase": recorded({
              name: "NativeDatabase",
              native: native.NativeDatabase,
            }),
            "ExpoSQLite.NativeStatement": recorded({
              name: "NativeStatement",
              native: native.NativeStatement,
            }),
          },
        });
        const { openDatabaseAsync } = vendor<typeof SqliteVendor>(
          "expo-sqlite/build/SQLiteDatabase.js"
        );

        const create = "create table if not exists product (code text, n int)";
        const insert = "insert into product values (?, ?)";
        const select = "select code, n from product where n > ?";

        yield* expectSameCalls(
          Effect.gen(function* () {
            const database = yield* Effect.promise(() =>
              openDatabaseAsync("catalog-fr.db")
            );
            yield* inTurn(
              () => database.runAsync(create),
              () =>
                database.withExclusiveTransactionAsync((transaction) =>
                  transaction.prepareAsync(insert).then((statement) =>
                    statement
                      .executeAsync("a", 1)
                      .then(() => statement.executeAsync("b", null))
                      .then(() => statement.finalizeAsync())
                  )
                ),
              () => database.getAllAsync(select, 0),
              () => database.closeAsync()
            );
          }),
          Effect.gen(function* () {
            const sqlite = yield* Sqlite.Sqlite;
            const database = yield* sqlite.open("catalog-fr.db");
            yield* database.run(create);
            yield* database.transaction((transaction) =>
              transaction.runEach(insert, [
                ["a", 1],
                ["b", null],
              ])
            );
            yield* database.all(select, 0);
          }).pipe(Effect.scoped, Effect.provide(Sqlite.layer))
        );
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
    );

    it.effect("files", () => {
      phone({
        os,
        has: {
          ...ids,
          "ExponentFileSystem.readAsStringAsync": () => Promise.resolve(""),
          "ExponentFileSystem.downloadResumableStartAsync": () =>
            Promise.resolve({ status: 200 }),
        },
      });
      const Vendor = vendor<typeof FileSystemVendor>(
        "expo-file-system/build/legacy/index.js"
      );
      const folder = `${Vendor.documentDirectory}pending/`;
      const photo = `${folder}a.jpg`;
      const url = "https://api.gloups.app/catalog.sqlite";
      const headers = { authorization: "Bearer synthetic" };

      return expectSameCalls(
        inTurn(
          () => Vendor.makeDirectoryAsync(folder, { intermediates: true }),
          () =>
            Vendor.writeAsStringAsync(photo, "AQID", { encoding: "base64" }),
          () =>
            Vendor.writeAsStringAsync(`${Vendor.cacheDirectory}a.json`, "{}"),
          () => Vendor.readAsStringAsync(photo, { encoding: "base64" }),
          () => Vendor.moveAsync({ from: photo, to: `${folder}b.jpg` }),
          () => Vendor.deleteAsync(folder, { idempotent: true }),
          () =>
            Vendor.createDownloadResumable(
              url,
              `${folder}part`,
              { headers },
              () => {}
            ).downloadAsync()
        ),
        Effect.gen(function* () {
          const files = yield* Files.Files;
          const pending = `${yield* files.documents}pending/`;
          yield* files.makeDirectory(pending);
          yield* files.write(`${pending}a.jpg`, new Uint8Array([1, 2, 3]));
          yield* files.write(`${yield* files.cache}a.json`, "{}");
          yield* files.read(`${pending}a.jpg`);
          yield* files.move(`${pending}a.jpg`, `${pending}b.jpg`);
          yield* files.remove(pending);
          yield* Stream.runDrain(
            files.download({ url, to: `${pending}part`, headers })
          );
        }).pipe(Effect.provide(Files.layer))
      );
    });

    it.effect("photo picker", () => {
      phone({
        os,
        has: {
          "ExponentImagePicker.launchImageLibraryAsync": () =>
            Promise.resolve({ assets: null, canceled: true }),
        },
      });
      const Vendor = vendor<typeof ImagePickerVendor>(
        "expo-image-picker/build/ImagePicker.js"
      );

      return expectSameCalls(
        inTurn(() =>
          Vendor.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 })
        ),
        Effect.flatMap(Photos.Photos, ({ pick }) => pick).pipe(
          Effect.provide(Photos.layer)
        )
      );
    });

    it.effect("photo resizing", () => {
      const image = recorded({
        name: "Image",
        native: class {
          readonly width = 4000;
          readonly height = 3000;
          saveAsync(): Promise<{ readonly uri: string }> {
            return Promise.resolve({ uri: "file:///cache/small.jpg" });
          }
          release(): void {}
        },
      });
      const Context = recorded({
        name: "Context",
        native: class {
          resize(): void {}
          renderAsync(): Promise<object> {
            return Promise.resolve(new image());
          }
          release(): void {}
        },
      });
      phone({
        os,
        has: { "ExpoImageManipulator.manipulate": () => new Context() },
      });
      const { ImageManipulator, SaveFormat } = vendor<
        typeof ImageManipulatorVendor
      >("expo-image-manipulator/build/index.js");

      return expectSameCalls(
        Effect.gen(function* () {
          const first = ImageManipulator.manipulate("file:///shot.jpg");
          const original = yield* Effect.promise(() => first.renderAsync());
          const second = ImageManipulator.manipulate(original);
          second.resize({ width: 1238 });
          const small = yield* Effect.promise(() => second.renderAsync());
          yield* Effect.promise(() =>
            small.saveAsync({ compress: 0.8, format: SaveFormat.JPEG })
          );
          small.release();
          second.release();
          original.release();
          first.release();
        }),
        Effect.flatMap(Photos.Photos, ({ shrink }) =>
          shrink("file:///shot.jpg")
        ).pipe(Effect.provide(Photos.layer))
      );
    });

    it.effect("haptics", () => {
      phone({ os });
      const Vendor = vendor<typeof HapticsVendor>(
        "expo-haptics/build/Haptics.js"
      );

      return expectSameCalls(
        inTurn(
          () => Vendor.impactAsync(Vendor.ImpactFeedbackStyle.Light),
          () => Vendor.selectionAsync(),
          () =>
            Vendor.notificationAsync(Vendor.NotificationFeedbackType.Success),
          () =>
            Vendor.notificationAsync(Vendor.NotificationFeedbackType.Warning),
          () => Vendor.notificationAsync(Vendor.NotificationFeedbackType.Error)
        ),
        Effect.flatMap(Haptics.Haptics, ({ play }) =>
          Effect.forEach(
            ["press", "step", "success", "warning", "error"] as const,
            play,
            { concurrency: 1 }
          )
        ).pipe(Effect.provide(Haptics.layer))
      );
    });

    it.effect("keep awake", () => {
      phone({ os, has: ids });
      const Vendor = vendor<typeof KeepAwakeVendor>(
        "expo-keep-awake/build/index.js"
      );

      return expectSameCalls(
        inTurn(
          () => Vendor.activateKeepAwakeAsync("a-uuid"),
          () => Vendor.deactivateKeepAwake("a-uuid")
        ),
        Effect.flatMap(KeepAwake.KeepAwake, ({ hold }) => hold).pipe(
          Effect.scoped,
          Effect.provide(KeepAwake.layer)
        )
      );
    });

    it.effect("window colour", () => {
      phone({ os });
      const Vendor = vendor<typeof SystemUiVendor>(
        "expo-system-ui/build/SystemUI.js"
      );

      return expectSameCalls(
        inTurn(() =>
          // What React Native's own `processColor` makes of #F5F0E8.
          Vendor.setBackgroundColorAsync(0xff_f5_f0_e8 as never)
        ),
        Effect.flatMap(SystemBackground.SystemBackground, ({ set }) =>
          set("#F5F0E8")
        ).pipe(Effect.provide(SystemBackground.layer))
      );
    });

    it.effect("languages", () => {
      phone({ os });
      const Vendor = vendor<typeof LocalizationVendor>(
        "expo-localization/build/Localization.js"
      );

      return expectSameCalls(
        inTurn(
          () => Vendor.getLocales(),
          () => Vendor.getCalendars()
        ),
        Effect.flatMap(Locales.Locales, ({ current, hours24 }) =>
          Effect.andThen(current, hours24)
        ).pipe(Effect.provide(Locales.layer))
      );
    });

    it.effect("reminders", () =>
      Effect.gen(function* () {
        phone({
          os,
          has: {
            "ExpoNotificationPermissionsModule.getPermissionsAsync": notYet,
            "ExpoNotificationPermissionsModule.requestPermissionsAsync": notYet,
            "ExpoNotificationPermissionsModule.getExactAlarmPermissionsAsync":
              notYet,
            "ExpoNotificationPermissionsModule.requestExactAlarmPermissionsAsync":
              notYet,
            "ExpoNotificationScheduler.getAllScheduledNotificationsAsync": () =>
              Promise.resolve([
                {
                  content: {},
                  identifier: "gloups.reminder.journal",
                  trigger: null,
                },
                { content: {}, identifier: "gloups.timer.2", trigger: null },
              ]),
            "ExpoNotificationPresenter.getPresentedNotificationsAsync": () =>
              Promise.resolve([
                { request: { content: {}, identifier: "gloups.timer.1" } },
              ]),
            "ExpoNotificationsEmitter.getLastNotificationResponse": () => null,
            "ExpoNotificationsEmitter.clearLastNotificationResponse": () => {},
          },
        });
        const BUILD = "expo-notifications/build";
        const { cancelAllScheduledNotificationsAsync } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/cancelAllScheduledNotificationsAsync.js`);
        const { getAllScheduledNotificationsAsync } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/getAllScheduledNotificationsAsync.js`);
        const { cancelScheduledNotificationAsync } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/cancelScheduledNotificationAsync.js`);
        const { dismissNotificationAsync } = vendor<typeof NotificationsVendor>(
          `${BUILD}/dismissNotificationAsync.js`
        );
        const { getPresentedNotificationsAsync } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/getPresentedNotificationsAsync.js`);
        const { dismissAllNotificationsAsync } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/dismissAllNotificationsAsync.js`);
        const {
          getExactAlarmPermissionsAsync,
          getPermissionsAsync,
          requestExactAlarmPermissionsAsync,
          requestPermissionsAsync,
        } = vendor<typeof NotificationsVendor>(
          `${BUILD}/NotificationPermissions.js`
        );
        const { scheduleNotificationAsync } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/scheduleNotificationAsync.js`);
        const { SchedulableTriggerInputTypes } = vendor<
          typeof NotificationsVendor
        >(`${BUILD}/Notifications.types.js`);
        const {
          addNotificationResponseReceivedListener,
          clearLastNotificationResponse,
          getLastNotificationResponse,
        } = vendor<typeof NotificationsVendor>(
          `${BUILD}/NotificationsEmitter.js`
        );

        // What it listens for by itself is the next test's.
        const ours = yield* Layer.build(Notifications.layer).pipe(
          Effect.provide(device)
        );

        yield* expectSameCalls(
          inTurn(
            () => getPermissionsAsync(),
            () => requestPermissionsAsync(),
            () => getExactAlarmPermissionsAsync(),
            () => requestExactAlarmPermissionsAsync(),
            () =>
              scheduleNotificationAsync({
                content: {
                  body: "Body",
                  data: { href: "/camera" },
                  title: "Title",
                },
                identifier: "gloups.reminder.journal",
                trigger: {
                  hour: 20,
                  minute: 30,
                  type: SchedulableTriggerInputTypes.DAILY,
                },
              }),
            () =>
              scheduleNotificationAsync({
                content: {
                  body: "Body",
                  data: { href: "/batch/session" },
                  sound: "default",
                  threadIdentifier: "gloups.timers",
                  title: "Title",
                },
                identifier: "gloups.timer.2",
                trigger: {
                  date: 90_000,
                  delivery: "alarmClock",
                  type: SchedulableTriggerInputTypes.DATE,
                },
              }),
            () => getAllScheduledNotificationsAsync(),
            () => cancelScheduledNotificationAsync("gloups.reminder.journal"),
            () => getAllScheduledNotificationsAsync(),
            () => cancelScheduledNotificationAsync("gloups.timer.2"),
            () =>
              scheduleNotificationAsync({
                content: {
                  body: "Body",
                  data: { href: "/batch/session" },
                  sound: "default",
                  threadIdentifier: "gloups.timers",
                  title: "Title",
                },
                identifier: "gloups.timer.2",
                trigger: null,
              }),
            () => getPresentedNotificationsAsync(),
            () => dismissNotificationAsync("gloups.timer.1"),
            () => cancelAllScheduledNotificationsAsync(),
            () => dismissAllNotificationsAsync(),
            () => addNotificationResponseReceivedListener(() => {}),
            () => getLastNotificationResponse(),
            () => clearLastNotificationResponse()
          ),
          Effect.gen(function* () {
            const notifications = yield* Notifications.Notifications;
            yield* notifications.permission;
            yield* notifications.request;
            yield* notifications.exact;
            yield* notifications.requestExact;
            yield* notifications.schedule({
              body: "Body",
              hour: 20,
              href: "/camera",
              id: "gloups.reminder.journal",
              minute: 30,
              title: "Title",
            });
            yield* notifications.schedule({
              at: 90_000,
              body: "Body",
              href: "/batch/session",
              id: "gloups.timer.2",
              title: "Title",
            });
            yield* notifications.cancelWhere(
              (id) => !Notifications.isTimer(id)
            );
            yield* notifications.ringLate({
              at: 90_000,
              body: "Body",
              href: "/batch/session",
              id: "gloups.timer.2",
              title: "Title",
            });
            yield* notifications.dismissWhere(Notifications.isTimer);
            yield* notifications.clear;
            // Listens, then leaves.
            yield* notifications.opened.pipe(
              Stream.interruptWhen(Effect.yieldNow),
              Stream.runDrain
            );
          }).pipe(Effect.provideContext(ours))
        );
      })
    );

    it.effect("a timer that ends while the app is open", () =>
      Effect.gen(function* () {
        let answer: ((event: object) => void) | undefined;
        phone({
          os,
          has: {
            "ExpoNotificationsHandlerModule.addListener": (
              event: unknown,
              listener: unknown
            ) => {
              if (event === "onHandleNotification") {
                answer = listener as (event: object) => void;
              }

              return { remove: () => {} };
            },
          },
        });
        /** Both come while the app is in front, and each waits for an answer. */
        const come = Effect.gen(function* () {
          for (const id of ["gloups.timer.2", "gloups.reminder.journal"]) {
            answer?.({
              id,
              notification: { request: { content: {}, identifier: id } },
            });
          }

          yield* settled;
        });
        const { setNotificationHandler } = vendor<typeof NotificationsVendor>(
          "expo-notifications/build/NotificationsHandler.js"
        );
        setNotificationHandler({
          handleNotification: ({ request: { identifier } }) => {
            const rings = identifier === "gloups.timer.2";

            return Promise.resolve({
              shouldPlaySound: rings,
              shouldSetBadge: false,
              shouldShowBanner: rings,
              shouldShowList: rings,
            });
          },
        });
        const expected = yield* callsOf(come);
        answer = undefined;
        yield* Notifications.layer.pipe(
          Layer.build,
          Effect.provide(device),
          callsOf
        );
        const calls = yield* callsOf(come);

        expect(expected).toMatchObject([
          [ANSWER, "gloups.timer.2", { shouldShowBanner: true }],
          [ANSWER, "gloups.reminder.journal", { shouldShowBanner: false }],
        ]);
        expect(calls).toStrictEqual(expected);
      })
    );

    it.effect("a reminder tapped", () =>
      Effect.gen(function* () {
        const data = { href: "/camera" };
        // Android writes it as text, which the vendor says it will stop doing.
        const content =
          os === "ios" ? { data } : { dataString: '{"href":"/camera"}' };
        const tap = { notification: { request: { content } } };
        phone({
          os,
          has: {
            "ExpoNotificationsEmitter.getLastNotificationResponse": () => tap,
            "ExpoNotificationsEmitter.clearLastNotificationResponse": () => {},
          },
        });
        const { mapNotificationResponse } = vendor<{
          readonly mapNotificationResponse: (response: unknown) => {
            readonly notification: {
              readonly request: {
                readonly content: { readonly data: unknown };
              };
            };
          };
        }>("expo-notifications/build/utils/mapNotificationResponse.js");

        const opened = yield* Notifications.Notifications.pipe(
          Effect.flatMap((notifications) =>
            Stream.runHead(notifications.opened)
          ),
          Effect.provide([Notifications.layer, device])
        );

        expect(
          mapNotificationResponse(tap).notification.request.content.data
        ).toStrictEqual(data);
        expect(opened).toStrictEqual(Option.some(data.href));
      })
    );

    it.effect("subscription", () => {
      const monthly = {
        identifier: "$rc_monthly",
        presentedOfferingContext: { offeringIdentifier: "default" },
        product: { priceString: "4,99 €" },
      };
      const isSetUp = { now: false };
      phone({
        os,
        has: {
          "RNPurchases.setupPurchases": () => {
            isSetUp.now = true;
          },
          "RNPurchases.isConfigured": () => Promise.resolve(isSetUp.now),
          "RNPurchases.getOfferings": () =>
            Promise.resolve({ current: { monthly } }),
          "RNPurchases.getCustomerInfo": () =>
            Promise.resolve({ managementURL: null }),
        },
      });
      const { default: Vendor } = vendor<typeof PurchasesVendor>(
        "react-native-purchases/dist/index.js"
      );
      const { revenueCatAndroidKey, revenueCatKey } = app.expo.extra;
      // The vendor checks before each call what our Layer knows by itself, and
      // sends the log to JavaScript once in a launch.
      const own = new Set([
        "RNPurchases.isConfigured",
        "RNPurchases.setLogHandler",
      ]);
      const asked = (calls: readonly Call[]) =>
        Arr.filter(calls, ([name]) => !own.has(name));

      return Effect.gen(function* () {
        const expected = yield* callsOf(
          inTurn(
            () =>
              Vendor.configure({
                apiKey: os === "ios" ? revenueCatKey : revenueCatAndroidKey,
                appUserID: "person-1",
              }),
            () => Vendor.getOfferings(),
            () => Vendor.purchasePackage(monthly as never),
            () => Vendor.restorePurchases(),
            () => Vendor.getCustomerInfo(),
            () => Vendor.logOut(),
            () => Vendor.logIn("person-2")
          )
        );
        isSetUp.now = false;

        const calls = yield* callsOf(
          Effect.gen(function* () {
            const purchases = yield* Purchases.Purchases;
            yield* purchases.signIn("person-1");
            yield* purchases.buyMonthly;
            yield* purchases.restore;
            yield* purchases.managementUrl;
            yield* purchases.signOut;
            yield* purchases.signIn("person-2");
          }).pipe(Effect.provide([Purchases.layer, device]))
        );

        expect(asked(calls)).toStrictEqual(asked(expected));

        // Before anything is said: the store's own log would name the person.
        const told = Arr.map(calls, ([name]) => name);
        const silenced = told.indexOf("RNPurchases.setLogHandler");
        expect(silenced).not.toBe(-1);
        expect(silenced).toBeLessThan(
          told.indexOf("RNPurchases.setupPurchases")
        );
      });
    });

    it.effect("Google's sheet", () => {
      phone({
        os,
        has: {
          "RNGoogleSignin.getConstants": () => ({ SIGN_IN_CANCELLED: "-5" }),
          "RNGoogleSignin.signIn": () =>
            Promise.resolve({ idToken: "a-token" }),
        },
      });
      const { GoogleSignin } = vendor<typeof GoogleVendor>(
        "@react-native-google-signin/google-signin/lib/module/signIn/GoogleSignin.js"
      );
      const { googleIosClientId, googleWebClientId } = app.expo.extra;
      const configure = () =>
        GoogleSignin.configure({
          iosClientId: googleIosClientId,
          webClientId: googleWebClientId,
        });

      return Effect.gen(function* () {
        const expected = yield* callsOf(
          inTurn(
            configure,
            () =>
              GoogleSignin.hasPlayServices({
                showPlayServicesUpdateDialog: true,
              }),
            () => GoogleSignin.signIn(),
            configure,
            () => GoogleSignin.signOut()
          )
        );
        const calls = yield* callsOf(
          Effect.gen(function* () {
            const sheets = yield* SignInSheets.SignInSheets;
            yield* sheets.google;
            yield* sheets.forgetGoogle;
          }).pipe(Effect.provide([SignInSheets.layer, device]))
        );

        // The vendor read them as it loaded.
        expect(calls).toStrictEqual([
          ["RNGoogleSignin.getConstants"],
          ...expected,
        ]);
      });
    });
  });
}

it.effect("Apple's sheet", () => {
  phone({
    os: "ios",
    has: {
      ...ids,
      "ExpoAppleAuthentication.requestAsync": () =>
        Promise.resolve({
          authorizationCode: "a-code",
          identityToken: "a-token",
          user: "a-user",
        }),
      "ExpoCrypto.digestStringAsync": () => Promise.resolve("a-hash"),
    },
  });
  const Vendor = vendor<typeof AppleVendor>(
    "expo-apple-authentication/build/AppleAuthentication.js"
  );
  const { AppleAuthenticationScope } = vendor<typeof AppleVendor>(
    "expo-apple-authentication/build/AppleAuthentication.types.js"
  );
  const Crypto = vendor<typeof CryptoVendor>("expo-crypto/build/Crypto.js");

  return expectSameCalls(
    inTurn(
      () => Vendor.isAvailableAsync(),
      () => Crypto.randomUUID(),
      () =>
        Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, "a-uuid"),
      () =>
        Vendor.signInAsync({
          nonce: "a-hash",
          requestedScopes: [AppleAuthenticationScope.EMAIL],
        })
    ),
    Effect.gen(function* () {
      const sheets = yield* SignInSheets.SignInSheets;
      yield* sheets.appleAvailable;
      yield* sheets.apple;
    }).pipe(Effect.provide(SignInSheets.layer))
  );
});

it.effect("Health", () => {
  phone({
    os: "ios",
    has: {
      "CoreModule.isHealthDataAvailable": () => true,
      "CoreModule.requestAuthorization": () => Promise.resolve(true),
      "CoreModule.subscribeToObserverQuery": () => "a-query",
      "CoreModule.unsubscribeQuery": () => true,
      "QuantityTypeModule.queryQuantitySamples": () => Promise.resolve([]),
      "QuantityTypeModule.queryStatisticsCollectionForQuantity": () =>
        Promise.resolve([]),
    },
  });
  const Vendor = vendor<typeof HealthVendor>(
    "@kingstinct/react-native-healthkit/lib/commonjs/healthkit.ios.js"
  );
  const { ComparisonPredicateOperator } = vendor<typeof HealthVendor>(
    "@react-native-healthkit/core/lib/commonjs/types/QueryOptions.js"
  );

  const now = phoneTime({ day: 20, hour: 12 });
  const since = phoneTime({ day: 6, hour: 12 });
  const midnight = phoneTime({ day: 6 });
  const eatenAt = phoneTime({ day: 20, hour: 11 });

  const meal = [
    ["HKQuantityTypeIdentifierDietaryEnergyConsumed", "kcal", 640],
    ["HKQuantityTypeIdentifierDietaryProtein", "g", 31],
    ["HKQuantityTypeIdentifierDietaryCarbohydrates", "g", 72],
    ["HKQuantityTypeIdentifierDietaryFatTotal", "g", 22],
  ] as const;
  const totals = (
    type:
      | "HKQuantityTypeIdentifierActiveEnergyBurned"
      | "HKQuantityTypeIdentifierStepCount",
    unit: string
  ) =>
    Vendor.queryStatisticsCollectionForQuantity(
      type,
      ["cumulativeSum"],
      midnight,
      { day: 1 },
      {
        filter: { date: { endDate: now, startDate: midnight } },
        unit: unit as never,
      }
    );
  const forget = (metadata: HealthVendor.PredicateWithMetadataKey) =>
    Arr.map(
      meal,
      ([type]) =>
        () =>
          Vendor.deleteObjects(type, { metadata })
    );

  return expectSameCalls(
    inTurn(
      () => Vendor.isHealthDataAvailable(),
      () =>
        Vendor.requestAuthorization({
          toRead: [
            "HKQuantityTypeIdentifierActiveEnergyBurned",
            "HKQuantityTypeIdentifierBodyMass",
            "HKQuantityTypeIdentifierStepCount",
            "HKQuantityTypeIdentifierHeight",
            "HKCharacteristicTypeIdentifierBiologicalSex",
            "HKCharacteristicTypeIdentifierDateOfBirth",
          ],
          toShare: [
            ...Arr.map(meal, ([type]) => type),
            "HKQuantityTypeIdentifierBodyMass",
          ],
        }),
      () => totals("HKQuantityTypeIdentifierActiveEnergyBurned", "kcal"),
      () => totals("HKQuantityTypeIdentifierStepCount", "count"),
      () =>
        Vendor.queryQuantitySamples("HKQuantityTypeIdentifierBodyMass", {
          ascending: true,
          filter: { date: { endDate: now, startDate: since } },
          limit: -1,
          unit: "kg",
        }),
      () => Vendor.getBiologicalSexAsync(),
      () => Vendor.getDateOfBirthAsync(),
      () =>
        Vendor.getMostRecentQuantitySample(
          "HKQuantityTypeIdentifierHeight",
          "cm"
        ),
      () =>
        Vendor.getMostRecentQuantitySample(
          "HKQuantityTypeIdentifierBodyMass",
          "kg"
        ),
      () =>
        Vendor.subscribeToChanges(
          "HKQuantityTypeIdentifierActiveEnergyBurned",
          () => {}
        ).remove(),
      ...forget({
        operatorType: ComparisonPredicateOperator.equalTo,
        value: "meal-1",
        withMetadataKey: "app.gloups.health.meal",
      }),
      ...Arr.map(
        meal,
        ([type, unit, value]) =>
          () =>
            Vendor.saveQuantitySample(type, unit, value, eatenAt, eatenAt, {
              "app.gloups.health.meal": "meal-1",
            } as never)
      ),
      () =>
        Vendor.saveQuantitySample(
          "HKQuantityTypeIdentifierBodyMass",
          "kg",
          72.4,
          eatenAt,
          eatenAt
        ),
      ...forget({ withMetadataKey: "app.gloups.health.meal" })
    ),
    Effect.gen(function* () {
      const health = yield* HealthStore.HealthStore;
      yield* health.isAvailable;
      yield* health.requestPermissions;
      yield* health.readActivity(since.getTime());
      yield* health.readWeights(since.getTime());
      yield* health.readBody;
      // Listens, then leaves.
      yield* health.activityChanges.pipe(
        Stream.interruptWhen(Effect.yieldNow),
        Stream.runDrain
      );
      yield* health.writeMeal({
        carbG: 72,
        eatenAt: eatenAt.getTime(),
        fatG: 22,
        id: "meal-1",
        kcal: 640,
        proteinG: 31,
      });
      yield* health.writeWeight({ at: eatenAt.getTime(), kg: 72.4 });
      yield* health.forgetAllMeals;
    }).pipe(Effect.provide(HealthStore.layer))
  );
});

it.effect("home screen widget", () => {
  phone({ os: "ios" });
  const { ExtensionStorage } = vendor<typeof WidgetVendor>(
    "@bacons/apple-targets/build/ExtensionStorage.js"
  );
  const storage = new ExtensionStorage("group.app.gloups.health");
  const reload = () => ExtensionStorage.reloadWidget("GloupsWidget");
  const day = {
    bonus: 0,
    budget: 2000,
    date: "2026-12-10",
    eaten: 1200,
    moved: 100,
    remaining: 800,
    usual: 250,
  };

  return expectSameCalls(
    inTurn(
      () =>
        storage.set(
          "day",
          '{"date":"2026-12-10","budget":2000,"eaten":1200,"remaining":800,"moved":100,"usual":250,"bonus":0}'
        ),
      reload,
      () => storage.set("language", "fr"),
      reload,
      () => storage.remove("day"),
      reload
    ),
    Effect.gen(function* () {
      const widget = yield* Widget.Widget;
      yield* widget.showDay(day);
      yield* widget.setLanguage("fr");
      yield* widget.clearDay;
    }).pipe(Effect.provide(Widget.layer))
  );
});
