// Pages made to do what the shell answers to.
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import {
  ScanSession,
  ScanSessionMessage,
} from "../src/ambient/components/ScanSession.ts";
import { Unsaved } from "../src/ambient/components/Unsaved.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

const ProfilePage = Native.component({
  name: "ProfilePage",
  model: Schema.Struct({ dirty: Schema.Boolean }),
  message: Message,
  reads: { unsaved: { provider: Unsaved, report: ({ dirty }) => dirty } },
}).make({
  init: () => ({ dirty: true }),
  subscriptions: ({ model }) => [model.dirty && Router.blocked("profile")],
  update: { Pressed: () => ({ dirty: false }) },
  view: (h) => h.view.prop("testID", "save").on("press", Message.Pressed()),
});

const WeekPage = Native.component({
  name: "WeekPage",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: () => {
    throw new Error("synthetic");
  },
});

const ScannerPage = Native.component({
  name: "ScannerPage",
  props: Schema.Struct({ mode: Schema.optional(Schema.Literal("shop")) }),
  model: Schema.Null,
  message: Message,
}).make({
  init: () => null,
  update: {
    Pressed: ($) =>
      $.send(
        ScanSession,
        ScanSessionMessage.Added({
          product: {
            barcode: "3017620422003",
            brand: null,
            imageUrl: null,
            kcalPer100: 120,
            name: "Synthetic yogurt",
            nutriscoreGrade: null,
            score: null,
          },
        })
      ),
  },
  view: (h) => h.view.prop("testID", "scan").on("press", Message.Pressed()),
});

export const made = { ProfilePage, ScannerPage, WeekPage };
