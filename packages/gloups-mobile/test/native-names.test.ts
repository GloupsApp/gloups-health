// These native names are no public API, and native ignores a prop it does not
// know. So an upgrade that renames one must fail here, not on a phone.
import { NodeServices } from "@effect/platform-node";

import "./native-views/react-native.ts";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Record from "effect/Record";
import { TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import { DateTimeWheel } from "../src/native/DateTimeWheel.ts";
import * as Insets from "../src/native/Insets.ts";
import { NativeStack, Tabs } from "../src/native/Screens.ts";
import { draw, type Os, type Said, say } from "./native-views/phone.ts";

const SCREENS = "react-native-screens/src/fabric";
const TABS = `${SCREENS}/tabs`;

/** Where each library declares the props and events of its view. */
const specs: Readonly<Record<string, string>> = {
  RNCSafeAreaProvider:
    "react-native-safe-area-context/src/specs/NativeSafeAreaProvider.ts",
  RNDateTimePicker:
    "@react-native-community/datetimepicker/src/specs/DateTimePickerNativeComponent.js",
  RNSModalScreen: `${SCREENS}/ModalScreenNativeComponent.ts`,
  RNSSafeAreaView: `${SCREENS}/safe-area/SafeAreaViewNativeComponent.ts`,
  RNSScreen: `${SCREENS}/ScreenNativeComponent.ts`,
  RNSScreenContentWrapper: `${SCREENS}/ScreenContentWrapperNativeComponent.ts`,
  RNSScreenStack: `${SCREENS}/ScreenStackNativeComponent.ts`,
  RNSScreenStackHeaderConfig: `${SCREENS}/ScreenStackHeaderConfigNativeComponent.ts`,
  RNSTabsBottomAccessory: `${TABS}/TabsBottomAccessoryNativeComponent.ts`,
  RNSTabsBottomAccessoryContent: `${TABS}/TabsBottomAccessoryContentNativeComponent.ts`,
  RNSTabsHostAndroid: `${TABS}/TabsHostAndroidNativeComponent.ts`,
  RNSTabsHostIOS: `${TABS}/TabsHostIOSNativeComponent.ts`,
  RNSTabsScreenAndroid: `${TABS}/TabsScreenAndroidNativeComponent.ts`,
  RNSTabsScreenIOS: `${TABS}/TabsScreenIOSNativeComponent.ts`,
};

/** What React Native gives every view. */
const everyView = [
  "accessibilityElementsHidden",
  "backgroundColor",
  "bottom",
  "collapsable",
  "flex",
  "height",
  "importantForAccessibility",
  "left",
  "position",
  "right",
  "top",
  "width",
];

/** What one platform's bar takes, sent to both. */
const elsewhere: Readonly<Record<string, readonly string[]>> = {
  RNSTabsHostAndroid: ["tabBarMinimizeBehavior", "tabBarTintColor"],
};

const app = (os: Os) =>
  draw(os, (h) => [
    Insets.SafeAreaProvider(h, say),
    DateTimeWheel(h, { at: 0, locale: "en", onPick: say, scheme: "light" }),
    NativeStack<Said, "push" | "modal">(h, {
      background: "#ffffff",
      entries: [
        { id: 0, route: "push" },
        { id: 1, route: "modal" },
      ],
      onDismissCancelled: say,
      onDismissed: say,
      options: (presentation) => ({ presentation }),
      screen: () =>
        Tabs(h, {
          accessory: () => false,
          androidBar: {
            background: "#ffffff",
            indicator: "#ffffff",
            label: "#ffffff",
            ripple: "#ffffff",
            selectedLabel: "#ffffff",
          },
          items: [
            {
              content: false,
              icon: 1,
              key: "today",
              selectedIcon: 1,
              title: "Today",
            },
          ],
          onSelect: say,
          provenance: 0,
          selected: "today",
          tint: "#ffffff",
        }),
    }),
  ]);

afterEach(() => {
  vi.unstubAllGlobals();
});

layer(Layer.merge(TestHost.layer(), NodeServices.layer))("native", (it) => {
  for (const os of ["ios", "android"] as const) {
    it.effect(`knows each prop and event it is sent, on ${os}`, () =>
      Effect.gen(function* () {
        vi.stubGlobal("expo", {
          modules: {
            ExpoGlassEffect: { isGlassEffectAPIAvailable: os === "ios" },
          },
        });
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const modules = yield* path.fromFileUrl(
          new URL("../../../node_modules", import.meta.url)
        );
        const phone = yield* app(os);

        const drawn = Arr.filter(
          Record.toEntries(specs),
          ([name]) => phone.all(name).length > 0
        );

        const unknown = yield* Effect.forEach(
          drawn,
          Effect.fnUntraced(function* ([name, file]) {
            const spec = yield* fs.readFileString(path.join(modules, file));

            return Arr.map(
              Arr.filter(
                Record.keys(phone.first(name).props),
                (prop) =>
                  !(
                    everyView.includes(prop) ||
                    elsewhere[name]?.includes(prop) ||
                    new RegExp(`\\b${prop}\\??:`, "u").test(spec)
                  )
              ),
              (prop) => `${name}.${prop}`
            );
          }),
          { concurrency: 1 }
        );

        expect(Arr.flatten(unknown)).toStrictEqual([]);
        expect(drawn.length).toBe(os === "ios" ? 11 : 8);
      })
    );
  }
});
