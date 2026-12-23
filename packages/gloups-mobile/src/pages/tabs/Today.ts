import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";

import { Unavailable } from "../Unavailable.ts";

export const TodayTabEvents = UiSchema.TaggedEnum({
  /** The day's plan is in the kitchen tab. */
  OpenedKitchen: {},
});

/** Holds the place of a page that is not built yet. */
export const TodayTab = Native.component({
  name: "TodayTab",
  model: Schema.Null,
  message: Schema.Never,
  events: TodayTabEvents,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => Unavailable(h),
});
