import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Native from "@effect/ui-native/Native";
import { Language } from "@gloups/domain/rules/language";
import { NutrientKey } from "@gloups/domain/rules/nutrient-levels";
import { productPortion, type ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { CloseAll, Eaten, Feel, LogProduct } from "#catalogue/commands";
import { Alternatives } from "#catalogue/components/Alternatives";
import { Figures, HowMuch, macrosOf } from "#catalogue/components/Amount";
import { Packaging } from "#catalogue/components/Packaging";
import { Verdict } from "#catalogue/components/Verdict";
import { firstPortion, pictureOf } from "#catalogue/product";
import { ReadProduct } from "#catalogue/queries/ReadProduct";
import { ShownProduct } from "#catalogue/ShownProduct";
import { formatCalories } from "#format/format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { Icon } from "#kit/Icon";
import { arrive } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import { SignedIn } from "#session/components/SignedIn";

import { AppRoute } from "../routes.ts";

const STEP = 10;

const Message = UiSchema.TaggedEnum({
  ChangedProduct: {},
  /** An amount, from the capsule or one of the portions. */
  Chose: { grams: Schema.Finite },
  PressedClose: {},
  PressedDescribe: {},
  PressedLog: {},
  PressedNutrient: { key: NutrientKey },
  PressedOther: { barcode: Schema.String },
  PressedPhoto: {},
  PressedRetry: {},
  Logged: { eaten: Schema.NullOr(Eaten) },
});

/** Asks again for a product nobody could be asked about. */
const LookAgain = Command.make(
  "Product.lookAgain",
  { args: { barcode: Schema.String, language: Language } },
  (args) => ReadProduct.invalidate(args)
);

/** For a product nobody knows, or one that did not come. */
const Missing = <Msg>(
  h: Look<Msg>,
  {
    isUnknown,
    onDescribe,
    onRetry,
  }: {
    readonly isUnknown: boolean;
    readonly onDescribe: Msg;
    readonly onRetry: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view
    .style({
      gap: space.md,
      paddingHorizontal: space.screen,
      paddingTop: space.lg,
    })
    .children(
      Heading(h, "title").children(
        t(
          language,
          isUnknown
            ? "logging.productScreen.unknownTitle"
            : "logging.productScreen.errorTitle"
        )
      ),
      Text(h, "body", "inkSecondary")
        .style({ marginBottom: space.sm })
        .children(
          t(
            language,
            isUnknown
              ? "logging.productScreen.unknownBody"
              : "logging.productScreen.errorBody"
          )
        ),
      !isUnknown &&
        Button(h, {
          id: "retry",
          label: t(language, "common.retry"),
          onPress: onRetry,
        }),
      Button(h, {
        id: "describe",
        label: t(language, "logging.productScreen.describe"),
        onPress: onDescribe,
        variant: isUnknown ? "primary" : "secondary",
      })
    );
};

/** Its figures are declared: nothing here was guessed. */
const Exact = <Msg>(h: Look<Msg>) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.positiveSoft,
      borderRadius: radius.pill,
      flexDirection: "row",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
    })
    .children(
      Icon({
        color: color.positiveText,
        name: "check",
        size: 13,
        weight: "bold",
      }),
      Text(h, "meta", "positiveText").children(
        t(language, "logging.productScreen.exact")
      )
    );
};

const PICTURE = { radius: 20, size: 88 };

const Name = <Msg>(
  h: Look<Msg>,
  { onPhoto, product }: { readonly product: ProductView; readonly onPhoto: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const picture = Packaging(h, { ...PICTURE, behind: "card", product });

  return h.view
    .style({ alignItems: "center", flexDirection: "row", gap: space.lg })
    .children(
      pictureOf(product) === null
        ? picture
        : Tap(h, { id: "photo", onPress: () => onPhoto })
            .prop(
              "accessibilityLabel",
              t(language, "logging.productScreen.enlarge")
            )
            .children(picture),
      h.view
        .style({ flex: 1, gap: 2 })
        .children(
          Heading(h, "heading").children(product.name),
          product.brand !== null &&
            Text(h, "caption", "inkSecondary").children(product.brand)
        )
    );
};

/**
 * A packaged product: what Gloups makes of it, how much was eaten, and what
 * that brings. Its figures are the label's.
 */
export const ProductPage = Native.component({
  name: "ProductPage",
  props: Schema.Struct(AppRoute.routes.Product.search),
  model: Schema.Struct({
    /** Null while it is the portion the packaging declares. */
    grams: Schema.NullOr(Schema.Finite),
    /** The phone could not keep the meal. */
    failed: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    product: {
      args: ({ props, reads }) => ({
        barcode: props.barcode,
        language: reads.app.language,
      }),
      // Another product takes this page when a better one is picked.
      dropPrevious: true,
      query: ReadProduct,
    },
  },
}).make({
  init: ($) =>
    $.set({ failed: false, grams: null }).run(
      ShownProduct.set($.props.barcode)
    ),
  onPropsChange: ({ barcode }, before) =>
    barcode === before.barcode ? undefined : Message.ChangedProduct(),
  update: ($, message) => {
    const { app, person } = $.reads;
    const { language } = app;
    const { barcode } = $.props;
    const shown = AsyncResult.value($.queries.product);

    return Message.match(message, {
      ChangedProduct: () =>
        $.set({ failed: false, grams: null }).run(ShownProduct.set(barcode)),
      Chose: ({ grams }) =>
        $.evolve({ grams: () => Math.max(STEP, Math.round(grams)) }),
      Logged: ({ eaten }) =>
        eaten === null
          ? $.evolve({ failed: true })
          : $.send(
              Toasts,
              ToastsMessage.Shown({
                toast: {
                  action: {
                    label: t(language, "logging.logged.undo"),
                    run: eaten.undo,
                  },
                  message: t(
                    language,
                    `logging.logged.added.${eaten.mealType}`,
                    { calories: formatCalories(eaten.kcal, language) }
                  ),
                },
              })
            ).run(
              Feel.make({ how: "success" }).pipe(Command.asNoop),
              // An open sheet hides the toast.
              CloseAll.make({}).pipe(Command.asNoop)
            ),
      PressedClose: () => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      PressedDescribe: () => $.run(AppRoute.Log.replace().pipe(Command.asNoop)),
      PressedLog: () =>
        Option.match(shown, {
          onNone: () => $.model,
          onSome: (product) =>
            $.evolve({ failed: false }).run(
              LogProduct.make({
                grams: $.model.grams ?? firstPortion(product.portions),
                person,
                product,
              }).pipe(Command.map((eaten) => Message.Logged({ eaten })))
            ),
        }),
      PressedNutrient: ({ key }) =>
        $.run(AppRoute.Nutrient.push({ params: { key } }).pipe(Command.asNoop)),
      PressedOther: ({ barcode: other }) =>
        $.run(
          AppRoute.Product.replace({ search: { barcode: other } }).pipe(
            Command.asNoop
          )
        ),
      PressedPhoto: () =>
        $.run(
          AppRoute.Photo.push({
            params: { id: barcode },
            search: { kind: "product" },
          }).pipe(Command.asNoop)
        ),
      PressedRetry: () =>
        $.run(LookAgain.make({ barcode, language }).pipe(Command.asNoop)),
    });
  },
  view: (h, { failed, grams: chosen }) => {
    const { app } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);
    const result = h.queries.product;
    const shown = AsyncResult.value(result);
    const onClose = Message.PressedClose();

    if (Option.isNone(shown)) {
      const missing = result.pipe(
        AsyncResult.error,
        Option.filter(() => !result.waiting)
      );

      return Option.match(missing, {
        onNone: () =>
          h.view
            .style({
              alignItems: "center",
              backgroundColor: color.background,
              flex: 1,
              justifyContent: "center",
            })
            .children(ActivityIndicator(h, { props: { color: color.accent } })),
        onSome: (error) =>
          Sheet(h, {
            children: Missing(h, {
              isUnknown: Predicate.isTagged(error, "ProductUnknown"),
              onDescribe: Message.PressedDescribe(),
              onRetry: Message.PressedRetry(),
            }),
            onClose,
          }),
      });
    }

    const product = shown.value;
    const grams = chosen ?? firstPortion(product.portions);
    const { portion } = productPortion(product, grams);
    const amount = t(language, "logging.productScreen.forGrams", {
      grams: formatDecimal(grams, language),
    });

    return Sheet(h, {
      children: [
        Scroll(h, { sheet: true })
          .contentContainerStyle({
            gap: 22,
            paddingBottom: 24,
            paddingTop: space.md,
          })
          .children(
            Name(h, { onPhoto: Message.PressedPhoto(), product }).pipe(
              arrive(app)
            ),
            h.view
              .style({ gap: 22 })
              .pipe(arrive(app, 1))
              .children(
                Verdict(h, {
                  onNutrient: (key) => Message.PressedNutrient({ key }),
                  product,
                }),
                Alternatives(h, {
                  // The page is whole without them.
                  fallback: () => h.view,
                  onEmit: {
                    Picked: ({ barcode }) => Message.PressedOther({ barcode }),
                  },
                  props: { barcode: product.barcode, language },
                })
              ),
            h.view
              .style({ gap: 6 })
              .pipe(arrive(app, 2))
              .children(
                HowMuch(h, {
                  grams,
                  onLess: Message.Chose({ grams: grams - STEP }),
                  onMore: Message.Chose({ grams: grams + STEP }),
                  onPick: (picked) => Message.Chose({ grams: picked }),
                  portions: product.portions,
                }),
                Arr.isReadonlyArrayNonEmpty(product.allergens) &&
                  Text(h, "caption", "inkSecondary")
                    .style({ paddingHorizontal: space.lg })
                    .children(
                      t(language, "logging.productScreen.allergens", {
                        allergens: Arr.join(product.allergens, ", "),
                      })
                    )
              ),
            Figures(h, { grams, portion }).pipe(arrive(app, 3))
          ),
        // The total and the button stay in reach while the sheet scrolls.
        BottomBar(h)
          .style({ alignItems: "center", flexDirection: "row" })
          .children(
            failed
              ? Text(h, "caption", "danger")
                  .props({ numberOfLines: 2, role: "alert" })
                  .style({ flex: 1 })
                  .children(t(language, "logging.productScreen.saveError"))
              : h.view.style({ flex: 1 }).children(
                  Text(h, "meta")
                    .prop("numberOfLines", 1)
                    .children(
                      `${amount} · ${formatCalories(portion.kcal, language)}`
                    ),
                  Text(h, "caption", "inkSecondary")
                    .prop("numberOfLines", 1)
                    .children(
                      ...Arr.flatMap(
                        macrosOf(h, portion),
                        ({ grams: weight, ink, label }, at) => [
                          at > 0 && " · ",
                          h.text
                            .style({ color: color[ink] })
                            .children(
                              `${Str.slice(label, 0, 1)} ${formatDecimal(weight, language)}`
                            ),
                        ]
                      )
                    )
                ),
            Button(h, {
              id: "log",
              label: t(
                language,
                failed ? "common.retry" : "logging.addFoodSheet.add"
              ),
              loading: h.isRunning(LogProduct),
              onPress: Message.PressedLog(),
            })
          ),
      ],
      onClose,
      right: Exact(h),
    });
  },
});
