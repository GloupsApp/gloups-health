import * as Appearance from "@effect/ui-native/kit/Appearance";
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

const Scheme = Schema.Literals(["light", "dark"]);

const Message = UiSchema.TaggedEnum({ SchemeChanged: { scheme: Scheme } });

/** The window's own colours, from `app.json`, so a launch shows no seam. */
export const background = { dark: "#17110D", light: "#F5F0E8" } as const;

export const App = Native.component({
  name: "App",
  props: Schema.Struct({ scheme: Scheme }),
  model: Scheme,
  message: Message,
}).make({
  init: ($) => $.props.scheme,
  update: { SchemeChanged: (_, { scheme }) => scheme },
  subscriptions: () => [
    Appearance.onChange((scheme) => Message.SchemeChanged({ scheme })),
  ],
  view: (h, scheme) =>
    h.view
      .props({ testID: "app" })
      .style({ backgroundColor: background[scheme], flex: 1 }),
});
