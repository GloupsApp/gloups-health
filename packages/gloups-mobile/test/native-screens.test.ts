import "./native-views/react-native.ts";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { TestHost } from "effect/ui/testing";
import { registerAsset } from "react-native/asset-registry";
import { afterEach, vi } from "vitest";

import {
  type AndroidBar,
  NativeStack,
  type ScreenOptions,
  Tabs,
} from "../src/native/Screens.ts";
import { draw, type Os, type Said, say } from "./native-views/phone.ts";

const push: ScreenOptions = { presentation: "push" };
const sheet: ScreenOptions = { presentation: "modal" };

/** Draws a stack whose routes are their own options. */
const stack = (os: Os, ...routes: readonly ScreenOptions[]) =>
  draw(os, (h) =>
    NativeStack<Said, ScreenOptions>(h, {
      background: "#ffffff",
      entries: Arr.map(routes, (route, id) => ({ id, route })),
      onDismissCancelled: (count) => say(`cancelled ${count}`),
      onDismissed: (count) => say(`dismissed ${count}`),
      options: (route) => route,
      screen: (page, { id }) => page.view.prop("testID", `page-${id}`),
    })
  );

const names = (os: Os, ...routes: readonly ScreenOptions[]) =>
  Effect.map(stack(os, ...routes), (phone) =>
    Arr.map(phone.first("RNSScreenStack").children, ({ name, props }) => [
      name,
      props["stackPresentation"],
    ])
  );

const glass = (available: boolean) => {
  vi.stubGlobal("expo", {
    modules: { ExpoGlassEffect: { isGlassEffectAPIAvailable: available } },
  });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

layer(TestHost.layer())("the stack", (it) => {
  it.effect("draws a sheet in iOS's own view, and Android's one view", () =>
    Effect.gen(function* () {
      const camera: ScreenOptions = { presentation: "fullScreenModal" };

      const ios = yield* names("ios", push, push, sheet, camera);
      const android = yield* names("android", push, sheet);

      expect(ios).toStrictEqual([
        ["RNSScreen", "push"],
        ["RNSScreen", "push"],
        ["RNSModalScreen", "modal"],
        ["RNSModalScreen", "fullScreenModal"],
      ]);

      expect(android).toStrictEqual([
        ["RNSScreen", "push"],
        ["RNSScreen", "modal"],
      ]);
    })
  );

  // Each has a cost on a phone when it is left out, and native says nothing.
  it.effect("sends what native needs of every screen", () =>
    Effect.gen(function* () {
      for (const os of ["ios", "android"] as const) {
        const phone = yield* stack(os, push, push);

        for (const { props } of phone.all("RNSScreen")) {
          expect(props).toMatchObject({
            // Shown: 0 would leave it out.
            activityState: 2,
            // Android's Back goes through the Router.
            gestureEnabled: os === "ios",
          });
        }

        // iOS draws its navigation bar over a screen that does not hide it.
        const headers = phone.all("RNSScreenStackHeaderConfig");
        expect(Arr.map(headers, ({ props }) => props["hidden"])).toStrictEqual([
          true,
          true,
        ]);
      }
    })
  );

  it.effect("pushes the first screen, whatever it asks for", () =>
    Effect.gen(function* () {
      const drawn = yield* names("ios", sheet, push);

      expect(drawn).toStrictEqual([
        ["RNSScreen", "push"],
        ["RNSScreen", "push"],
      ]);
    })
  );

  it.effect("raises over a sheet a screen iOS would push under it", () =>
    Effect.gen(function* () {
      const drawn = yield* names("ios", push, sheet, push);

      expect(drawn).toStrictEqual([
        ["RNSScreen", "push"],
        ["RNSModalScreen", "modal"],
        ["RNSModalScreen", "modal"],
      ]);
    })
  );

  it.effect("says how many screens a gesture closed", () =>
    Effect.gen(function* () {
      const phone = yield* stack("ios", push, sheet);

      yield* phone.fire(phone.first("RNSModalScreen"), "topDismissed", {
        dismissCount: 1,
      });

      expect(phone.said()).toBe("dismissed 1");
    })
  );

  it.effect("keeps a blocked screen, and says someone tried to leave", () =>
    Effect.gen(function* () {
      const phone = yield* stack("ios", push, { ...sheet, blocked: true });
      const { props } = phone.first("RNSScreen");
      const blocked = phone.first("RNSModalScreen");

      yield* phone.fire(blocked, "topNativeDismissCancelled", {
        dismissCount: 1,
      });

      expect([
        props["preventNativeDismiss"],
        blocked.props["preventNativeDismiss"],
        phone.said(),
      ]).toStrictEqual([false, true, "cancelled 1"]);
    })
  );

  it.effect("hides the screens below from the screen reader", () =>
    Effect.gen(function* () {
      const phone = yield* stack("android", push, push);

      expect(
        Arr.map(phone.all("RNSScreen"), ({ props }) => [
          props["accessibilityElementsHidden"],
          props["importantForAccessibility"],
        ])
      ).toStrictEqual([
        [true, "no-hide-descendants"],
        [false, "auto"],
      ]);
    })
  );
});

// What Metro makes of a static import.
const icon = registerAsset({
  hash: "0",
  height: 24,
  httpServerLocation: "/assets/tabs",
  name: "bowl",
  scales: [1],
  type: "png",
  width: 24,
});

const androidBar: AndroidBar = {
  background: "#ffffff",
  indicator: "#ff0000",
  label: "#000000",
  ripple: "#00ff00",
  selectedLabel: "#0000ff",
};

const tabs = (os: Os) =>
  draw(os, (h) =>
    Tabs(h, {
      accessory: (placement) => h.view.prop("testID", placement),
      androidBar,
      items: Arr.map(["today", "kitchen"], (key) => ({
        content: h.view.prop("testID", key),
        icon,
        key,
        selectedIcon: icon,
        title: key,
      })),
      onSelect: (key, provenance) => say([key, provenance]),
      provenance: 3,
      selected: "today",
      tint: "#ff0000",
    })
  );

layer(TestHost.layer())("the tab bar", (it) => {
  it.effect("gives back the tab native chose, and its count", () =>
    Effect.gen(function* () {
      const phone = yield* tabs("ios");
      const host = phone.first("RNSTabsHostIOS");

      yield* phone.fire(host, "topTabSelected", {
        actionOrigin: "user",
        provenance: 4,
        selectedScreenKey: "kitchen",
      });

      expect(host.props["navStateRequest"]).toStrictEqual({
        baseProvenance: 3,
        selectedScreenKey: "today",
      });

      expect(phone.said()).toStrictEqual(["kitchen", 4]);
    })
  );

  it.effect(
    "names each icon as its platform does, and keeps its own colours",
    () =>
      Effect.gen(function* () {
        const ios = (yield* tabs("ios")).first("RNSTabsScreenIOS");
        const android = (yield* tabs("android")).first("RNSTabsScreenAndroid");
        const picture = expect.objectContaining({
          uri: expect.stringContaining("bowl"),
        });

        expect(ios.props).toMatchObject({
          iconImageRenderingMode: "original",
          iconImageSource: picture,
          iconType: "image",
          selectedIconImageRenderingMode: "original",
          selectedIconImageSource: picture,
        });

        expect(android.props).toMatchObject({
          iconTinting: "original",
          imageIconResource: picture,
          selectedIconTinting: "original",
          selectedImageIconResource: picture,
        });
      })
  );

  // iOS keeps what a screen reader first read of a tab, whatever its title
  // becomes, unless the name is given to it.
  it.effect("names each tab for the screen reader", () =>
    Effect.gen(function* () {
      const ios = (yield* tabs("ios")).first("RNSTabsScreenIOS");

      expect(ios.props).toMatchObject({
        tabBarItemAccessibilityLabel: "today",
        title: "today",
      });
    })
  );

  it.effect("sends Android's colours as numbers, and iOS none of them", () =>
    Effect.gen(function* () {
      const ios = (yield* tabs("ios")).first("RNSTabsScreenIOS");
      const android = (yield* tabs("android")).first("RNSTabsScreenAndroid");

      expect(ios.props).not.toHaveProperty("standardAppearance");
      expect(android.props["standardAppearance"]).toMatchObject({
        normal: { tabBarItemTitleFontColor: 0xff_00_00_00 },
        selected: { tabBarItemTitleFontColor: 0xff_00_00_ff },
        tabBarBackgroundColor: 0xff_ff_ff_ff,
        tabBarItemActiveIndicatorColor: 0xff_ff_00_00,
      });
    })
  );

  it.effect("shrinks iOS's bar as the page scrolls down", () =>
    Effect.gen(function* () {
      const host = (yield* tabs("ios")).first("RNSTabsHostIOS");

      expect(host.props["tabBarMinimizeBehavior"]).toBe("onScrollDown");
    })
  );

  it.effect("keeps Android's content above the bar", () =>
    Effect.gen(function* () {
      const content = (yield* tabs("android")).first("RNSSafeAreaView");

      expect(content.props["edges"]).toMatchObject({ bottom: true });
    })
  );

  it.effect("draws both forms of the accessory where glass exists", () =>
    Effect.gen(function* () {
      glass(true);
      const phone = yield* tabs("ios");

      expect(
        Arr.map(
          phone.first("RNSTabsBottomAccessory").children,
          ({ children, props }) => [
            props["environment"],
            Arr.map(children, (child) => child.props["testID"]),
          ]
        )
      ).toStrictEqual([
        ["regular", ["regular"]],
        ["inline", ["inline"]],
      ]);
    })
  );

  // Android's host takes nothing but tabs, and stops the app otherwise.
  it.effect("draws no accessory on Android, nor before iOS 26", () =>
    Effect.gen(function* () {
      const android = yield* tabs("android");
      glass(false);
      const old = yield* tabs("ios");

      expect([
        ...android.all("RNSTabsBottomAccessory"),
        ...old.all("RNSTabsBottomAccessory"),
      ]).toStrictEqual([]);
    })
  );
});
