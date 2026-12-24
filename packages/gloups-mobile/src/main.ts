import "./native/runtime.ts";
import "@effect/ui-native/networking";
import * as AppState from "@effect/ui-native/kit/AppState";
import * as NativeApp from "@effect/ui-native/NativeApp";
import * as NativeHttpClient from "@effect/ui-native/NativeHttpClient";
import * as NativeRouter from "@effect/ui-native/NativeRouter";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { expo } from "../app.json";
import { App, props } from "./App.ts";
import * as CrashReports from "./crash/CrashReports.ts";
import * as Files from "./native/services/Files.ts";
import * as Haptics from "./native/services/Haptics.ts";
import * as HealthStore from "./native/services/HealthStore.ts";
import * as KeepAwake from "./native/services/KeepAwake.ts";
import * as Locales from "./native/services/Locales.ts";
import * as Notifications from "./native/services/Notifications.ts";
import * as Photos from "./native/services/Photos.ts";
import * as Purchases from "./native/services/Purchases.ts";
import * as SecureStore from "./native/services/SecureStore.ts";
import * as SignInSheets from "./native/services/SignInSheets.ts";
import * as Sqlite from "./native/services/Sqlite.ts";
import * as Storage from "./native/services/Storage.ts";
import * as SystemBackground from "./native/services/SystemBackground.ts";
import * as Widget from "./native/services/Widget.ts";
import * as ReminderCommands from "./reminders/commands.ts";
import * as OpenedReminders from "./reminders/opened.ts";
import { RemindersLive } from "./reminders/Reminders.ts";
import { AppRoute, linkedPath } from "./routes.ts";
import * as SessionCommands from "./session/commands.ts";
import { phoneCatalogue } from "./session/phone-catalogue.ts";
import { connectionLive } from "./session/services/Connection.ts";
import { KeptSessionLive } from "./session/services/KeptSession.ts";
import { OpenJournalLive } from "./session/services/OpenJournal.ts";
import { signInServerLive } from "./session/services/SignInServer.ts";
import * as LanguageSync from "./sync/language.ts";
import * as WaitingPhotos from "./sync/WaitingPhotos.ts";
import * as Telemetry from "./telemetry/Telemetry.ts";

const startedAt = Effect.runSync(Clock.currentTimeMillis);

const phone = Layer.mergeAll(
  AppState.layerVisibility,
  Files.layer,
  Haptics.layer,
  HealthStore.layer,
  KeepAwake.layer,
  Locales.layer,
  NativeRouter.layer({ prefixes: linkedPath, routes: AppRoute }),
  Notifications.layer,
  Photos.layer,
  Purchases.layer,
  SecureStore.layer,
  SignInSheets.layer,
  Sqlite.layer,
  Storage.layer,
  SystemBackground.layer,
  Widget.layer
);

const origin = expo.extra.apiUrl;

/** Development counts nothing. */
const events = __DEV__
  ? Layer.empty
  : Telemetry.layer({ origin, release: expo.version });

/** What the app adds to the phone, before its first screen. */
const services = Layer.mergeAll(
  LanguageSync.layer,
  ReminderCommands.layer,
  SessionCommands.layer
).pipe(
  Layer.provideMerge(phoneCatalogue),
  Layer.provideMerge(
    Layer.mergeAll(
      connectionLive({ origin }),
      KeptSessionLive,
      OpenJournalLive,
      RemindersLive,
      signInServerLive({ origin }),
      WaitingPhotos.layer
    )
  ),
  Layer.provideMerge(Telemetry.countedHttp),
  Layer.provideMerge(events),
  Layer.provide(NativeHttpClient.layer),
  Layer.provideMerge(phone)
);

/** What waits for the first screen. */
const drawn = Layer.merge(
  OpenedReminders.layer,
  Telemetry.started(startedAt)
).pipe(Layer.provide(NativeApp.mount(App, props)));

NativeApp.register(drawn.pipe(Layer.provide(services), CrashReports.reported));
