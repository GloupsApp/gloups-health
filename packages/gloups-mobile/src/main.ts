import "./native/runtime.ts";
import * as AppState from "@effect/ui-native/kit/AppState";
import * as NativeApp from "@effect/ui-native/NativeApp";
import * as NativeHttpClient from "@effect/ui-native/NativeHttpClient";
import * as NativeRouter from "@effect/ui-native/NativeRouter";
import * as Layer from "effect/Layer";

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
import { AppRoute } from "./routes.ts";

const phone = Layer.mergeAll(
  AppState.layerVisibility,
  Files.layer,
  Haptics.layer,
  HealthStore.layer,
  KeepAwake.layer,
  Locales.layer,
  NativeHttpClient.layer,
  NativeRouter.layer({ prefixes: ["gloups://"], routes: AppRoute }),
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

NativeApp.register(
  NativeApp.mount(App, props).pipe(Layer.provide(phone), CrashReports.reported)
);
