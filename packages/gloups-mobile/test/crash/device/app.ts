// An app that goes wrong on purpose, to see on a phone what a crash report
// holds. It stands for src/main.ts in a release build; ingest.ts beside it
// receives the reports, and tells how to run both.
import "../../../src/native/runtime.ts";
import { Pressable } from "@effect/ui-native/kit/Pressable";
import * as Native from "@effect/ui-native/Native";
import * as NativeApp from "@effect/ui-native/NativeApp";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import * as CrashReports from "../../../src/crash/CrashReports.ts";
import { turbo } from "../../../src/native/services/Module.ts";
import { EMAIL, MEAL } from "./marks.ts";

const quoting = () => new TypeError(`${EMAIL} ate ${MEAL}`);

const Ways = Schema.Literals([
  "A JavaScript error",
  "A rejected promise",
  "A component",
  "A native crash",
]);

const Message = UiSchema.TaggedEnum({
  Pressed: { way: Ways },
  Went: {},
});

interface RNSentry {
  readonly addBreadcrumb: (breadcrumb: object) => void;
  readonly crash: () => void;
  readonly setContext: (key: string, value: object) => void;
  readonly setExtra: (key: string, value: string) => void;
  readonly setTag: (key: string, value: string) => void;
  readonly setUser: (user: object, more: object) => void;
}

const sentry = turbo<RNSentry>("RNSentry");

/** Fills what a native report could take from the app, then crashes. */
const crash = sentry("crash", (native) => {
  native.setUser({ email: EMAIL, id: EMAIL, username: MEAL }, { meal: MEAL });
  native.setTag("meal", MEAL);
  native.setExtra("meal", MEAL);
  native.setContext("meal", { name: MEAL });
  native.addBreadcrumb({ category: "meal", level: "info", message: MEAL });
  native.crash();
});

const GoWrong = Command.make(
  "GoWrong",
  { args: { way: Ways } },
  Effect.fnUntraced(function* ({ way }) {
    if (way === "A JavaScript error") {
      queueMicrotask(() => {
        throw quoting();
      });
    } else if (way === "A rejected promise") {
      void Promise.reject(quoting());
    } else if (way === "A native crash") {
      yield* Effect.ignore(crash);
    }

    return Message.Went();
  })
);

const Broken = Native.component({
  name: "Broken",
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => true,
  update: () => true,
  view: () => {
    throw quoting();
  },
});

const App = Native.component({
  name: "App",
  model: Schema.Struct({ broken: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ broken: false }),
  update: {
    Pressed: ($, { way }) =>
      way === "A component"
        ? $.set({ broken: true })
        : $.run(GoWrong.make({ way })),
    Went: ($) => $,
  },
  view: (h, { broken }) =>
    h.view
      .style({ flex: 1, gap: 24, justifyContent: "center", padding: 32 })
      .children(
        ...Arr.map(Ways.literals, (way) =>
          Pressable(h, { onPress: Message.Pressed({ way }) })
            .key(way)
            .children(h.text.style({ fontSize: 24 }).children(way))
        ),
        broken &&
          Broken(h, { fallback: () => h.text.children("It is caught.") })
      ),
});

NativeApp.register(NativeApp.mount(App, {}).pipe(CrashReports.reported));
