import * as BackHandler from "@effect/ui-native/kit/BackHandler";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import {
  ScanSession,
  ScanSessionMessage,
} from "#ambient/components/ScanSession";
import { t } from "#i18n/index";
import { theme } from "#kit/theme";
import { hasLiquidGlass } from "#native/Glass";
import { Tabs } from "#native/Screens";
import { type Report, Telemetry } from "#telemetry/Telemetry";

import bowlSelected from "../../assets/tabs/bowl-selected.png";
import bowl from "../../assets/tabs/bowl.png";
import curveSelected from "../../assets/tabs/curve-selected.png";
import curve from "../../assets/tabs/curve.png";
import panSelected from "../../assets/tabs/pan-selected.png";
import pan from "../../assets/tabs/pan.png";
import slidersSelected from "../../assets/tabs/sliders-selected.png";
import sliders from "../../assets/tabs/sliders.png";
import { AppRoute } from "../routes.ts";
import { Accessory, FloatingAccessory } from "./Accessory.ts";
import { KitchenTab } from "./tabs/Kitchen.ts";
import { ProgressTab } from "./tabs/Progress.ts";
import { SettingsTab } from "./tabs/Settings.ts";
import { TodayTab } from "./tabs/Today.ts";
import { Unavailable } from "./Unavailable.ts";

const Message = UiSchema.TaggedEnum({
  /** Nothing covers the tabs any more, or yet. */
  Uncovered: {},
  /** Native's own count comes back with each tab it selects. */
  SelectedTab: { key: Schema.String, provenance: Schema.Int },
  OpenedKitchen: {},
  PressedAdd: {},
  SentToToday: {},
  PressedBack: {},
  PressedCompare: {},
  PressedEnd: {},
});

/** What each tab is counted as: the names of the older builds. */
const COUNTED: Readonly<Record<string, Report["operation"]>> = {
  kitchen: "cuisine",
  progress: "progress",
  settings: "settings",
  today: "home",
};

/** The tabs share one route, so what counts the routes leaves it to them. */
const CountTab = Command.make(
  "Tabs.count",
  { args: { from: Schema.String, to: Schema.String } },
  Effect.fnUntraced(function* ({ from, to }) {
    const { track } = yield* Telemetry;

    if (from !== to) {
      yield* track({
        name: "screen",
        operation: COUNTED[to] ?? "unknown",
        outcome: "success",
      });
    }
  })
);

const counted = (from: string, to: string) =>
  CountTab.make({ from, to }).pipe(Command.asNoop);

/** The app's first screen: four tabs, and what the bar carries over them. */
export const TabsPage = Native.component({
  name: "TabsPage",
  props: Schema.Struct({
    /** Whether another screen is over it. */
    covered: Schema.Boolean,
    /** Grows each time a screen over the tabs leaves for today. */
    todays: Schema.Int,
  }),
  model: Schema.Struct({
    selected: Schema.String,
    provenance: Schema.Int,
    /** How often Today led to the kitchen for its evening. */
    evenings: Schema.Int,
  }),
  message: Message,
  reads: { app: Ambient, products: ScanSession },
}).make({
  init: ($) => {
    const first = $.set({ evenings: 0, provenance: 0, selected: "today" });

    return $.props.covered ? first : first.run(counted("", "today"));
  },
  onPropsChange: ({ covered, todays }, before) => {
    if (todays !== before.todays) {
      return Message.SentToToday();
    }

    return before.covered && !covered ? Message.Uncovered() : undefined;
  },
  update: {
    OpenedKitchen: ($) =>
      $.evolve({ evenings: Num.increment, selected: "kitchen" }).run(
        counted($.model.selected, "kitchen")
      ),
    PressedAdd: ($) => $.run(AppRoute.Camera.push().pipe(Command.asNoop)),
    PressedBack: ($) =>
      $.evolve({ selected: "today" }).run(counted($.model.selected, "today")),
    PressedCompare: ($) => $.run(AppRoute.Session.push().pipe(Command.asNoop)),
    PressedEnd: ($) => $.send(ScanSession, ScanSessionMessage.Cleared()),
    // It is counted once nothing is over it.
    SentToToday: ($) => $.evolve({ selected: "today" }),
    Uncovered: ($) => $.run(counted("", $.model.selected)),
    SelectedTab: ($, { key, provenance }) =>
      $.evolve({ provenance, selected: key }).run(
        counted($.model.selected, key)
      ),
  },
  // Android's Back leaves the app from the first tab only. A screen over the
  // tabs gets it before they do.
  subscriptions: ({ model, props }) => [
    !props.covered &&
      model.selected !== "today" &&
      BackHandler.onPress(Message.PressedBack()),
  ],
  view: (h, { evenings, provenance, selected }) => {
    const { insets, language, scheme } = h.reads.app;
    const { color } = theme(scheme);
    const fallback = () => Unavailable(h);
    const accessory = {
      onAdd: Message.PressedAdd(),
      onCompare: Message.PressedCompare(),
      onEnd: Message.PressedEnd(),
      products: h.reads.products,
    };

    const pages = {
      kitchen: KitchenTab(h, { fallback, props: { evenings } }),
      progress: ProgressTab(h, { fallback }),
      settings: SettingsTab(h, {
        fallback,
        props: { shown: selected === "settings" },
      }),
      today: TodayTab(h, {
        fallback,
        onEmit: { OpenedKitchen: () => Message.OpenedKitchen() },
        props: { onScreen: !h.props.covered && selected === "today" },
      }),
    };
    // The view gathers what each page requires, so that the four are one type.
    const page = (key: keyof typeof pages) =>
      h.view.style({ flex: 1 }).children(pages[key]);

    return h.view.style({ flex: 1 }).children(
      Tabs(h, {
        accessory: (placement) => Accessory(h, { ...accessory, placement }),
        androidBar: {
          background: color.card,
          indicator: color.surface,
          label: color.inkSecondary,
          ripple: color.surface,
          selectedLabel: color.accentText,
        },
        // The icons keep their own two tones: the tint only reaches the words.
        items: [
          {
            content: page("today"),
            icon: bowl,
            key: "today",
            selectedIcon: bowlSelected,
            title: t(language, "home.tabs.today"),
          },
          {
            content: page("kitchen"),
            icon: pan,
            key: "kitchen",
            selectedIcon: panSelected,
            title: t(language, "home.tabs.kitchen"),
          },
          {
            content: page("progress"),
            icon: curve,
            key: "progress",
            selectedIcon: curveSelected,
            title: t(language, "home.tabs.progress"),
          },
          {
            content: page("settings"),
            icon: sliders,
            key: "settings",
            selectedIcon: slidersSelected,
            title: t(language, "home.tabs.settings"),
          },
        ],
        onSelect: (key, count) =>
          Message.SelectedTab({ key, provenance: count }),
        provenance,
        selected,
        tint: color.accentText,
      }),
      // No tab has a title bar: without it, what scrolls shows by the clock.
      h.view.style({
        backgroundColor: color.background,
        height: insets.top,
        left: 0,
        pointerEvents: "none",
        position: "absolute",
        right: 0,
        top: 0,
      }),
      !hasLiquidGlass() && FloatingAccessory(h, accessory)
    );
  },
});
