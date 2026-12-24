import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import type { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { Packaging } from "#catalogue/components/Packaging";
import { Row } from "#catalogue/components/Rows";
import { ScoreBadge } from "#catalogue/components/Score";
import { CatalogueHere } from "#catalogue/queries/CatalogueHere";
import { LONGEST_SEARCH, SearchNames } from "#catalogue/queries/SearchNames";
import { t } from "#i18n/index";
import { AboveKeyboard } from "#kit/AboveKeyboard";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { SearchField } from "#kit/SearchField";
import { sheetTop } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { AppRoute } from "../routes.ts";

/** Long enough not to search on the first letter, short enough for "riz". */
const SHORTEST = 2;

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedProduct: { barcode: Schema.String },
  PressedStale: {},
  Searched: { query: Schema.String },
});

/** Better to say so than to let someone look for what came out since. */
const Stale = <Msg>(h: Look<Msg>, onPress: Msg) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return Tap(h, { id: "stale", onPress: () => onPress })
    .prop("accessibilityLabel", t(language, "logging.products.staleLabel"))
    .style({
      alignItems: "center",
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      flexDirection: "row",
      gap: space.md,
      marginBottom: space.lg,
      padding: space.md,
      paddingLeft: space.lg,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.accent,
          borderRadius: 8,
          height: 30,
          justifyContent: "center",
          width: 30,
        })
        .children(Icon({ color: "#FFFFFF", name: "package", size: 17 })),
      h.view
        .style({ flex: 1, gap: 1 })
        .children(
          Text(h, "label").children(t(language, "logging.products.staleTitle")),
          Text(h, "caption", "inkSecondary").children(
            t(language, "logging.products.staleBody")
          )
        ),
      Icon({
        color: color.inkTertiary,
        name: "chevron",
        size: 13,
        weight: "bold",
      })
    );
};

const captionOf = (
  { brand, kcalPer100 }: ProductView,
  h: Look<unknown>
): string => {
  const line = t(h.reads.app.language, "logging.products.per100", {
    kcal: Math.round(kcalPer100),
  });

  return brand === null ? line : `${brand} · ${line}`;
};

/**
 * A product by its name, for when the barcode is out of reach: the jar is at
 * home, the packaging is gone, or the code will not read.
 */
export const ProductsPage = Native.component({
  name: "ProductsPage",
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  reads: { app: Ambient },
  queries: {
    found: {
      args: ({ model, reads }) =>
        model.text.length < SHORTEST
          ? undefined
          : { language: reads.app.language, text: model.text },
      query: SearchNames,
    },
    here: { args: () => ({}), query: CatalogueHere },
    latest: {
      args: ({ queries }) =>
        queries.here.pipe(
          AsyncResult.value,
          Option.flatMapNullishOr(({ held }) => held),
          Option.map(({ country }) => ({ input: { country } })),
          Option.getOrUndefined
        ),
      query: GloupsUI.OfflineManifest,
    },
  },
}).make({
  init: () => ({ text: "" }),
  update: {
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedProduct: ($, { barcode }) =>
      $.run(
        AppRoute.Product.replace({ search: { barcode } }).pipe(Command.asNoop)
      ),
    PressedStale: ($) => $.run(AppRoute.Offline.replace().pipe(Command.asNoop)),
    Searched: ($, { query }) =>
      $.evolve({ text: Str.slice(query, 0, LONGEST_SEARCH) }),
  },
  view: (h, { text }) => {
    const { app } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);
    const { found, here, latest } = h.queries;
    const isSearching = text.length >= SHORTEST;
    const products = isSearching
      ? found.pipe(
          AsyncResult.value,
          Option.getOrElse(() => [])
        )
      : [];
    const isStale = Option.all([
      AsyncResult.value(here),
      AsyncResult.value(latest),
    ]).pipe(
      Option.exists(
        ([{ held }, manifest]) =>
          held !== null &&
          manifest !== null &&
          held.country === manifest.country &&
          held.version !== manifest.version
      )
    );
    const isEmpty =
      AsyncResult.isSuccess(found) &&
      !found.waiting &&
      Arr.isReadonlyArrayEmpty(products);
    const say = (words: string) =>
      Text(h, "body", "inkSecondary")
        .prop("accessibilityLiveRegion", "polite")
        .style({ paddingHorizontal: space.lg })
        .children(words);

    const page = h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        h.view
          .style({
            gap: space.sm,
            paddingHorizontal: space.screen,
            paddingTop: sheetTop(app) + space.sm,
          })
          .children(
            Heading(h, "title").children(t(language, "logging.products.title")),
            h.view
              .style({
                alignItems: "center",
                flexDirection: "row",
                gap: space.md,
              })
              .children(
                h.view.style({ flex: 1 }).children(
                  SearchField(h, {
                    onEmit: {
                      Searched: ({ query }) => Message.Searched({ query }),
                    },
                    props: {
                      autoFocus: true,
                      placeholder: t(
                        language,
                        "logging.products.searchPlaceholder"
                      ),
                    },
                  })
                ),
                Tap(h, { id: "close", onPress: Message.PressedClose() })
                  .prop("accessibilityLabel", t(language, "common.close"))
                  .style({ justifyContent: "center", minHeight: 44 })
                  .children(
                    Text(h, "body", "accentText").children(
                      t(language, "common.cancel")
                    )
                  )
              )
          ),
        Scroll(h, { sheet: true })
          .prop("automaticallyAdjustKeyboardInsets", true)
          .contentContainerStyle({ gap: 6, paddingTop: space.lg })
          .children(
            isStale && Stale(h, Message.PressedStale()),
            isSearching &&
              found.waiting &&
              ActivityIndicator(h, { props: { color: color.accent } }).style({
                marginTop: 20,
              }),
            isSearching &&
              isEmpty &&
              say(t(language, "logging.products.empty")),
            isSearching &&
              AsyncResult.isFailure(found) &&
              !found.waiting &&
              say(t(language, "logging.products.error")),
            Arr.isReadonlyArrayNonEmpty(products) &&
              Eyebrow(h)
                .style({ paddingHorizontal: space.lg })
                .children(
                  t(language, "logging.products.results", {
                    count: products.length,
                  })
                ),
            Arr.isReadonlyArrayNonEmpty(products) &&
              Group(h).children(
                Arr.map(products, (product, at) =>
                  Row(h, {
                    caption: captionOf(product, h),
                    end: product.score !== null && ScoreBadge(h, product.score),
                    id: product.barcode,
                    last: at === products.length - 1,
                    lead: Packaging(h, { product, size: 44 }),
                    lines: 2,
                    minHeight: 64,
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
          )
      );

    return AboveKeyboard(h, page);
  },
});
