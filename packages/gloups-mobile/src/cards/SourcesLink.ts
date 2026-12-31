import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { ArrowRow } from "#days/components/Disclosure";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

/**
 * The way to where the figures come from, beside each figure someone may act
 * on: a row in a list, or a line under what it explains.
 */
export const SourcesLink = Native.component({
  name: "SourcesLink",
  props: Schema.Struct({ look: Schema.Literals(["row", "line"]) }),
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    Pressed: ($) => $.run(AppRoute.Sources.push().pipe(Command.asNoop)),
  },
  view: (h) => {
    const label = t(h.reads.app.language, "details.sources.title");
    const id = "sources";
    const onPress = Message.Pressed();

    return h.props.look === "row"
      ? ArrowRow(h, { id, label, onPress })
      : Tap(h, { id, onPress })
          .prop("accessibilityLabel", label)
          .style({ justifyContent: "center", minHeight: 44 })
          .children(
            Text(h, "caption", "accentText")
              .style({ textDecorationLine: "underline" })
              .children(label)
          );
  },
});
