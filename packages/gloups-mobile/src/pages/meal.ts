import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";

import { AppRoute } from "../routes.ts";
import { Unavailable } from "./Unavailable.ts";

const Message = UiSchema.TaggedEnum({ PressedClose: {} });

/** Holds the place of a page that is not built yet. */
export const MealPage = Native.component({
  name: "MealPage",
  props: Schema.Struct({
    ...AppRoute.routes.Meal.params,
    ...AppRoute.routes.Meal.search,
  }),
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
  },
  view: (h) => Unavailable(h, { onClose: Message.PressedClose() }),
});
