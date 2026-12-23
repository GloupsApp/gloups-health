import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";

import { Ambient } from "#ambient/components/Ambient";

import { Unavailable } from "../Unavailable.ts";

/** Holds the place of a page that is not built yet. */
export const ProgressTab = Native.component({
  name: "ProgressTab",
  model: Schema.Null,
  message: Schema.Never,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => Unavailable(h),
});
