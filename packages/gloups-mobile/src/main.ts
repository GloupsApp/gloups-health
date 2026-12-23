import "./native/runtime.ts";
import * as Appearance from "@effect/ui-native/kit/Appearance";
import * as NativeApp from "@effect/ui-native/NativeApp";
import * as Effect from "effect/Effect";

import { App } from "./App.ts";

NativeApp.register(
  NativeApp.mount(
    App,
    Effect.map(Appearance.get, (scheme) => ({ scheme }))
  )
);
