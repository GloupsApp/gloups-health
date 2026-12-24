import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { Language } from "@gloups/domain/rules/language";
import { isValidBarcode } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Group } from "#kit/Group";
import { Eyebrow, Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { perHundred } from "../product.ts";
import { Packaging } from "./Packaging.ts";
import { Row } from "./Rows.ts";
import { Badge } from "./Score.ts";

const Message = UiSchema.TaggedEnum({
  Pressed: { barcode: Schema.String },
});

const AlternativesEvents = UiSchema.TaggedEnum({
  Picked: { barcode: Schema.String },
});

/**
 * Better products of the same aisle. The page never waits for them, and does
 * without them when there are none or nobody answers.
 */
export const Alternatives = Native.component({
  name: "Alternatives",
  props: Schema.Struct({ barcode: Schema.String, language: Language }),
  model: Schema.Null,
  message: Message,
  events: AlternativesEvents,
  reads: { app: Ambient },
  queries: {
    better: {
      args: ({ props }) =>
        isValidBarcode(props.barcode) ? { input: props } : undefined,
      // Those of another product would be read as this one's.
      dropPrevious: true,
      query: GloupsUI.ProductAlternatives,
    },
  },
}).make({
  init: () => null,
  update: {
    Pressed: ($, { barcode }) => $.emit(AlternativesEvents.Picked({ barcode })),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;
    const { space } = theme(scheme);
    const better = h.queries.better.pipe(
      AsyncResult.value,
      Option.getOrElse(() => [])
    );

    if (Arr.isReadonlyArrayEmpty(better)) {
      return h.view;
    }

    return h.view.style({ gap: 6 }).children(
      h.view
        .style({
          alignItems: "baseline",
          flexDirection: "row",
          justifyContent: "space-between",
          paddingHorizontal: space.lg,
        })
        .children(
          Eyebrow(h).children(t(language, "logging.productVerdict.instead")),
          Text(h, "caption", "inkSecondary").children(
            t(language, "logging.productVerdict.sameAisle")
          )
        ),
      Group(h).children(
        Arr.map(better, (product, at) =>
          Row(h, {
            caption: perHundred(product, language),
            end: Badge(h, {
              fill: product.nutriscoreGrade <= "b" ? "positive" : "accent",
              ink: "onBand",
              text: Str.toUpperCase(product.nutriscoreGrade),
            }),
            id: product.barcode,
            last: at === better.length - 1,
            lead: Packaging(h, { product, size: 40 }),
            minHeight: 60,
            onPress: Message.Pressed({ barcode: product.barcode }),
            title: product.name,
          })
            .key(product.barcode)
            .prop(
              "accessibilityLabel",
              t(language, "logging.productVerdict.view", {
                name: product.name,
              })
            )
        )
      )
    );
  },
});
