// The system's own screens, sheets and tab bar: react-native-screens' native
// views, without its React wrapper. Their names and props are not a public
// JavaScript API, so recheck both platforms at each upgrade of the library.
import type * as Native from "@effect/ui-native/Native";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import type { Entry } from "effect/ui/RouterStack";
import resolveAssetSource from "react-native/Libraries/Image/resolveAssetSource";

import { hasLiquidGlass } from "./Glass.ts";
import { nativeView } from "./view.ts";

const fill = { bottom: 0, left: 0, position: "absolute", right: 0, top: 0 };

/** How a screen arrives: `modal` is the page sheet, which a swipe closes. */
export type Presentation = "push" | "modal" | "fullScreenModal";

export interface ScreenOptions {
  readonly presentation: Presentation;
  readonly animation?: "default" | "fade" | undefined;
  /** Refuses the swipe that would close the screen, and reports it instead. */
  readonly blocked?: boolean | undefined;
}

interface Dismissal {
  /** How many screens the gesture closed, or would have. */
  readonly dismissCount: number;
}

interface ScreenEvents {
  readonly dismissed: Dismissal;
  readonly nativeDismissCancelled: Dismissal;
}

const stack = nativeView()("rnsStack", {
  viewName: "RNSScreenStack",
  defaults: { flex: 1 },
});

// What react-native-screens' own component sends with every screen.
const screenDefaults = (host: Native.ViewHost) => ({
  ...fill,
  activityState: 2,
  collapsable: false,
  // Android's Back goes to the Router, which decides what it closes.
  gestureEnabled: host.os === "ios",
  gestureResponseDistance: { bottom: -1, end: -1, start: -1, top: -1 },
  replaceAnimation: "push",
  sheetAllowedDetents: [1],
  sheetLargestUndimmedDetent: -1,
});

const pushed = nativeView<ScreenEvents>()("rnsScreen", {
  viewName: "RNSScreen",
  defaults: screenDefaults,
});

// iOS lays a sheet out in a view of its own; Android has one view for all.
const presented = nativeView<ScreenEvents>()("rnsModalScreen", {
  viewName: (_, host) => (host.os === "ios" ? "RNSModalScreen" : "RNSScreen"),
  defaults: screenDefaults,
});

const wrapper = nativeView()("rnsContent", {
  viewName: "RNSScreenContentWrapper",
  defaults: { collapsable: false, flex: 1 },
});

// Without it, iOS shows its navigation bar.
const hiddenHeader = nativeView()("rnsHeader", {
  viewName: "RNSScreenStackHeaderConfig",
  defaults: { hidden: true, position: "absolute" },
});

/**
 * The Router's entries as system screens, the last one on top.
 *
 * Native closes a screen before anything here knows: go back as many entries
 * as `onDismissed` says. A blocked screen stays, and `onDismissCancelled` says
 * how many entries the person meant to go back: run that `Router.back`, which
 * the held block stops and reports as an attempt.
 */
export const NativeStack = <Msg, A, R = never>(
  h: Native.H<Msg>,
  options: {
    readonly entries: readonly Entry<A>[];
    readonly background: Native.Color;
    readonly options: (route: A) => ScreenOptions;
    readonly onDismissed: (count: number) => Msg;
    readonly onDismissCancelled: (count: number) => Msg;
    readonly screen: (
      h: Native.H<Msg>,
      entry: Entry<A>
    ) => Native.NoTextInput<Msg, R>;
  }
) => {
  const top = options.entries.length - 1;
  const screens = Arr.map(options.entries, (entry) => ({
    ...options.options(entry.route),
    entry,
  }));
  // The first screen has nothing to rise over, so it is never a sheet.
  const firstSheet = Option.getOrElse(
    Arr.findFirstIndex(
      screens,
      ({ presentation }, index) => index > 0 && presentation !== "push"
    ),
    () => screens.length
  );

  return stack(h)
    .prop("nativeContainerBackgroundColor", options.background)
    .children(
      Arr.map(screens, ({ animation, blocked, entry, presentation }, index) => {
        const covered = index < top;
        const sheet = index >= firstSheet;
        // iOS pushes a screen under an open sheet, where nobody sees it.
        const raised = presentation === "push" ? "modal" : presentation;

        return (sheet ? presented : pushed)(h)
          .key(String(entry.id))
          .props({
            accessibilityElementsHidden: covered,
            importantForAccessibility: covered ? "no-hide-descendants" : "auto",
            preventNativeDismiss: blocked ?? false,
            screenId: String(entry.id),
            stackAnimation: animation ?? "default",
            stackPresentation: sheet ? raised : "push",
          })
          .on("dismissed", ({ dismissCount }) =>
            options.onDismissed(dismissCount)
          )
          .on("nativeDismissCancelled", ({ dismissCount }) =>
            options.onDismissCancelled(dismissCount)
          )
          .children(
            wrapper(h)
              .style({ backgroundColor: options.background })
              .children(options.screen(h, entry)),
            hiddenHeader(h)
          );
      })
    );
};

/** Where the system shows the accessory: over the bar, or within it. */
export type Placement = "regular" | "inline";

interface TabSelected {
  readonly selectedScreenKey: string;
  readonly provenance: number;
}

interface TabsEvents {
  readonly tabSelected: TabSelected;
}

const tabsHost = nativeView<TabsEvents>()("rnsTabs", {
  viewName: (_, host) =>
    host.os === "ios" ? "RNSTabsHostIOS" : "RNSTabsHostAndroid",
  defaults: { flex: 1, height: "100%", width: "100%" },
});

/** Both states of an icon, in its own colours, under each platform's names. */
const setIcon =
  (names: { readonly ios: string; readonly android: string }) =>
  (node: NativeNode, asset: unknown, host: Native.ViewHost) => {
    const name = names[host.os === "ios" ? "ios" : "android"];
    host.set(node, name, resolveAssetSource(asset));
  };

/** The colours of Android's bar, which native only reads inside one prop. */
export interface AndroidBar {
  readonly background: Native.Color;
  readonly label: Native.Color;
  readonly selectedLabel: Native.Color;
  /** The mark behind the icon of the selected tab. */
  readonly indicator: Native.Color;
  readonly ripple: Native.Color;
}

const tab = nativeView()("rnsTab", {
  viewName: (_, host) =>
    host.os === "ios" ? "RNSTabsScreenIOS" : "RNSTabsScreenAndroid",
  defaults: (host) => ({
    ...fill,
    collapsable: false,
    ...(host.os === "ios"
      ? {
          iconImageRenderingMode: "original",
          iconType: "image",
          isTitleUndefined: false,
          selectedIconImageRenderingMode: "original",
        }
      : { iconTinting: "original", selectedIconTinting: "original" }),
  }),
  props: {
    androidBar: (node, value, host) => {
      const bar = value as AndroidBar | undefined;

      host.set(
        node,
        "standardAppearance",
        bar === undefined || host.os === "ios"
          ? undefined
          : {
              normal: { tabBarItemTitleFontColor: host.color(bar.label) },
              selected: {
                tabBarItemTitleFontColor: host.color(bar.selectedLabel),
              },
              tabBarBackgroundColor: host.color(bar.background),
              tabBarItemActiveIndicatorColor: host.color(bar.indicator),
              tabBarItemActiveIndicatorEnabled: true,
              tabBarItemRippleColor: host.color(bar.ripple),
            }
      );
    },
    icon: setIcon({ android: "imageIconResource", ios: "iconImageSource" }),
    selectedIcon: setIcon({
      android: "selectedImageIconResource",
      ios: "selectedIconImageSource",
    }),
  },
});

// Android draws a tab's content under the bar; iOS insets its scroll views.
const tabContent = nativeView()("rnsTabContent", {
  viewName: (_, host) => (host.os === "ios" ? "RCTView" : "RNSSafeAreaView"),
  defaults: {
    collapsable: false,
    edges: { bottom: true, left: false, right: false, top: false },
    flex: 1,
    insetType: "all",
  },
});

const accessory = nativeView()("rnsAccessory", {
  viewName: "RNSTabsBottomAccessory",
  defaults: { ...fill, collapsable: false },
});

const accessoryContent = nativeView()("rnsAccessoryContent", {
  viewName: "RNSTabsBottomAccessoryContent",
  defaults: { ...fill, collapsable: false },
});

export interface TabItem<Msg, R = never> {
  readonly key: string;
  readonly title: string;
  /** A picture from a static `import`, shown in its own colours. */
  readonly icon: number;
  readonly selectedIcon: number;
  readonly content: Native.NoTextInput<Msg, R>;
}

/**
 * The system tab bar. Keep both values `onSelect` gives and pass them back as
 * `selected` and `provenance`: native counts its own changes, and ignores a
 * request made before the last one.
 *
 * The accessory needs the tab bar of iOS 26. Elsewhere nothing shows it: draw
 * it over the bar when `hasLiquidGlass()` is false.
 */
export const Tabs = <Msg, R = never, RA = never>(
  h: Native.H<Msg>,
  options: {
    readonly selected: string;
    readonly provenance: number;
    readonly tint: Native.Color;
    readonly androidBar?: AndroidBar | undefined;
    readonly items: readonly TabItem<Msg, R>[];
    readonly onSelect: (key: string, provenance: number) => Msg;
    readonly accessory?:
      | ((placement: Placement) => Native.NoTextInput<Msg, RA>)
      | undefined;
  }
) => {
  const { accessory: draw } = options;
  // Native keeps both, and shows the one that fits as the bar shrinks.
  const drawn = (placement: Placement) =>
    accessoryContent(h)
      .key(placement)
      .prop("environment", placement)
      .children(draw?.(placement));

  return tabsHost(h)
    .props({
      navStateRequest: {
        baseProvenance: options.provenance,
        selectedScreenKey: options.selected,
      },
      tabBarMinimizeBehavior: "onScrollDown",
      tabBarTintColor: options.tint,
    })
    .on("tabSelected", ({ provenance, selectedScreenKey }) =>
      options.onSelect(selectedScreenKey, provenance)
    )
    .children(
      Arr.map(options.items, (item) =>
        tab(h)
          .key(item.key)
          .props({
            androidBar: options.androidBar,
            icon: item.icon,
            screenKey: item.key,
            selectedIcon: item.selectedIcon,
            // Without it, iOS goes on reading the title the tab first had.
            tabBarItemAccessibilityLabel: item.title,
            tabBarItemTestID: `tab-${item.key}`,
            title: item.title,
          })
          .children(tabContent(h).children(item.content))
      ),
      draw !== undefined &&
        hasLiquidGlass() &&
        accessory(h)
          .key("accessory")
          .children(drawn("regular"), drawn("inline"))
    );
};
