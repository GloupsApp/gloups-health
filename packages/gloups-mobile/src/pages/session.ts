import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import {
  type ScannedProduct,
  ScanSession,
  ScanSessionMessage,
} from "#ambient/components/ScanSession";
import { BackToScanner } from "#catalogue/commands";
import { Row } from "#catalogue/components/Rows";
import { ScoreBadge, ScoreRing } from "#catalogue/components/Score";
import { perHundred } from "#catalogue/product";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Scroll } from "#kit/Scroll";
import { sheetTop } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  PressedClear: {},
  PressedClose: {},
  PressedMore: {},
  PressedProduct: { barcode: Schema.String },
});

/** The best mark first. A product without one goes last, and is not left out. */
const byScore = Order.mapInput(
  Order.flip(Order.Number),
  ({ score }: ScannedProduct) => score?.value ?? -1
);

/** The products scanned one after the other: where two jars off a shelf get settled. */
export const SessionPage = Native.component({
  name: "SessionPage",
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient, products: ScanSession },
}).make({
  init: () => null,
  update: {
    PressedClear: ($) =>
      $.send(ScanSession, ScanSessionMessage.Cleared()).run(
        Router.Back.make({}).pipe(Command.asNoop)
      ),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedMore: ($) => $.run(BackToScanner.make({}).pipe(Command.asNoop)),
    PressedProduct: ($, { barcode }) =>
      $.run(
        AppRoute.Product.push({ search: { barcode } }).pipe(Command.asNoop)
      ),
  },
  view: (h) => {
    const { app, products } = h.reads;
    const { insets, language, scheme } = app;
    const { color, font, space } = theme(scheme);
    const ranked = Arr.sort(products, byScore);
    const [best] = ranked;

    const header = h.view
      .style({
        alignItems: "flex-end",
        flexDirection: "row",
        gap: space.md,
        justifyContent: "space-between",
        paddingHorizontal: space.screen + space.xs,
        paddingTop: sheetTop(app) + space.xs,
      })
      .children(
        h.view.style({ flex: 1 }).children(
          Text(h, "caption", "inkSecondary").children(
            t(language, "logging.session.inProgress")
          ),
          Heading(h, "title").children(
            products.length === 1
              ? t(language, "logging.session.oneProduct")
              : t(language, "logging.session.products", {
                  count: products.length,
                })
          )
        ),
        Tap(h, { id: "clear", onPress: Message.PressedClear() })
          .prop("accessibilityLabel", t(language, "logging.session.clearLabel"))
          .style({
            justifyContent: "center",
            marginBottom: space.xs,
            minHeight: 44,
          })
          .children(
            Text(h, "body", "accentText").children(
              t(language, "logging.session.clear")
            )
          )
      );

    return h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        header,
        Scroll(h, { sheet: true })
          .contentContainerStyle({
            gap: 6,
            paddingBottom: space.lg,
            paddingHorizontal: space.screen,
            paddingTop: space.lg,
          })
          .children(
            best !== undefined &&
              best.score !== null &&
              Group(h)
                .style({
                  alignItems: "center",
                  flexDirection: "row",
                  gap: space.md,
                  marginBottom: space.lg,
                  padding: space.lg,
                })
                .children(
                  ScoreRing(h, {
                    fontSize: 18,
                    score: best.score,
                    size: 56,
                    stroke: 7,
                  }),
                  Text(h, "caption", "inkSecondary")
                    .style({ flex: 1 })
                    .children(
                      t(language, "logging.session.bestBefore"),
                      h.text
                        .style({ ...font.bodyHeavy, color: color.ink })
                        .children(best.name),
                      t(language, "logging.session.bestAfter", {
                        band: Str.toLowerCase(
                          t(language, `logging.product.band.${best.score.band}`)
                        ),
                        value: best.score.value,
                      })
                    )
                ),
            Arr.isArrayNonEmpty(ranked) &&
              Eyebrow(h)
                .style({ paddingHorizontal: space.lg })
                .children(t(language, "logging.session.ranking")),
            Arr.isArrayNonEmpty(ranked) &&
              Group(h).children(
                Arr.map(ranked, (product, at) =>
                  Row(h, {
                    caption: perHundred(product, language),
                    end: ScoreBadge(h, product.score),
                    id: product.barcode,
                    last: at === ranked.length - 1,
                    lead: Text(h, "meta", "inkSecondary")
                      .style({ minWidth: 16 })
                      .children(String(at + 1)),
                    lines: 2,
                    onPress: Message.PressedProduct({
                      barcode: product.barcode,
                    }),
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
          ),
        h.view
          .style({
            flexDirection: "row",
            gap: space.sm,
            paddingBottom: insets.bottom + 14,
            paddingHorizontal: space.screen,
          })
          .children(
            Button(h, {
              id: "more",
              label: t(language, "logging.session.scanMore"),
              onPress: Message.PressedMore(),
            }).style({ flex: 1 }),
            Button(h, {
              id: "close",
              label: t(language, "common.close"),
              onPress: Message.PressedClose(),
              variant: "secondary",
            })
          )
      );
  },
});
