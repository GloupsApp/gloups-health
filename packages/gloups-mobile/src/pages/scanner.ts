import * as AppState from "@effect/ui-native/kit/AppState";
import * as Linking from "@effect/ui-native/kit/Linking";
import * as Native from "@effect/ui-native/Native";
import { shownShopping } from "@gloups/client/overlay";
import { SavedShopping } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import {
  ScannedProduct,
  ScanSession,
  ScanSessionMessage,
} from "#ambient/components/ScanSession";
import { Feel, LookUp, TakeOffList } from "#catalogue/commands";
import { RoundButton } from "#catalogue/components/RoundButton";
import { TypeCode } from "#catalogue/components/TypeCode";
import {
  Compare,
  Reticle,
  ShopCard,
  ToList,
} from "#catalogue/components/Viewfinder";
import { matchingItem } from "#catalogue/shopping-match";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import {
  BarcodeCamera,
  permission,
  requestPermission,
} from "#native/PlateCamera";
import { SignedIn } from "#session/components/SignedIn";

import { AppRoute } from "../routes.ts";
import { Unavailable } from "./Unavailable.ts";

const Allowed = Schema.Struct({
  granted: Schema.Boolean,
  /** Once false, only the system's settings can allow the camera. */
  canAskAgain: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  /** What the phone says of the camera, asked or not. */
  Allowed: { allowed: Allowed },
  CameBack: {},
  PressedAllow: {},
  PressedClose: {},
  PressedCompare: {},
  PressedNames: {},
  PressedPage: { barcode: Schema.String },
  PressedSettings: {},
  PressedTake: { name: Schema.String, itemId: Schema.NullOr(Schema.String) },
  PressedType: {},
  LeftTyping: {},
  /** The camera says it again for as long as it sees it. */
  Saw: { barcode: Schema.String },
  Found: { barcode: Schema.String, product: ScannedProduct },
  Missed: { barcode: Schema.String, unknown: Schema.Boolean },
  /** The same code may be looked up again. */
  Forgot: { barcode: Schema.String },
  Took: { listed: Schema.Boolean },
  NotTaken: {},
  Hushed: {},
});

const refused = { canAskAgain: false, granted: false };

const ReadPermission = Command.make("Scanner.readPermission", {}, () =>
  permission.pipe(
    Effect.orElseSucceed(() => refused),
    Effect.map((allowed) => Message.Allowed({ allowed }))
  )
);

const AskPermission = Command.make("Scanner.askPermission", {}, () =>
  requestPermission.pipe(
    Effect.orElseSucceed(() => refused),
    Effect.map((allowed) => Message.Allowed({ allowed }))
  )
);

/**
 * A barcode read again within this time is the same jar still in frame. One
 * that nobody knows must not be looked up at every picture.
 */
const Forget = Command.make(
  "Scanner.forget",
  { args: { barcode: Schema.String } },
  ({ barcode }) =>
    Effect.as(Effect.sleep("4 seconds"), Message.Forgot({ barcode }))
);

const Hush = Command.make("Scanner.hush", { mode: "switch" }, () =>
  Effect.as(Effect.sleep("2500 millis"), Message.Hushed())
);

/** Said once the system no longer asks, or before it does. */
const Permission = <Msg>(
  h: Look<Msg>,
  {
    canAskAgain,
    onAllow,
    onClose,
    onSettings,
    onType,
  }: {
    readonly canAskAgain: boolean;
    readonly onAllow: Msg;
    readonly onClose: Msg;
    readonly onSettings: Msg;
    readonly onType: Msg;
  }
) => {
  const { insets, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view
    .style({
      backgroundColor: color.background,
      flex: 1,
      gap: space.md,
      paddingHorizontal: space.screen,
      paddingTop: insets.top + 72,
    })
    .children(
      h.view
        .style({
          left: space.lg,
          position: "absolute",
          top: insets.top + space.sm,
        })
        .children(
          RoundButton(h, {
            icon: "close",
            id: "close",
            label: t(language, "common.close"),
            onPress: onClose,
          })
        ),
      Icon({ color: color.accentText, name: "camera", size: 40 }),
      Heading(h, "title").children(
        t(language, "logging.scanner.permissionTitle")
      ),
      Text(h, "body", "inkSecondary")
        .style({ marginBottom: space.sm })
        .children(t(language, "logging.scanner.permissionBody")),
      Button(h, {
        id: "allow",
        label: t(
          language,
          canAskAgain ? "logging.scanner.allow" : "common.openSettings"
        ),
        onPress: canAskAgain ? onAllow : onSettings,
      }),
      Button(h, {
        id: "type",
        label: t(language, "logging.scanner.typeCode"),
        onPress: onType,
        variant: "ghost",
      })
    );
};

/**
 * A camera for barcodes alone. Reading labels in a shop is a different errand
 * from logging a meal, so it has no shutter to press by mistake. A code read
 * never leaves the camera: its product drops on the pile, which is the only way
 * to walk an aisle with this open.
 */
export const ScannerPage = Native.component({
  name: "ScannerPage",
  props: Schema.Struct({
    ...AppRoute.routes.Scanner.search,
    /** Whether another screen is over it: the camera then stops. */
    covered: Schema.Boolean,
  }),
  model: Schema.Struct({
    /** Null until the phone has said. */
    allowed: Schema.NullOr(Allowed),
    looking: Schema.Array(Schema.String),
    note: Schema.NullOr(Schema.String),
    recent: Schema.Array(Schema.String),
    /** Whether a line is on its way: a second press comes before it is ticked. */
    taking: Schema.Boolean,
    typing: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn, products: ScanSession },
  queries: {
    outbox: { args: () => ({}), query: Waiting },
    sheet: {
      // In a shop the errand is the list, and the camera the same.
      args: ({ props, reads }) =>
        props.mode === "shop" ? { person: reads.person } : undefined,
      query: SavedShopping,
    },
  },
}).make({
  init: ($) =>
    $.set({
      allowed: null,
      looking: [],
      note: null,
      recent: [],
      taking: false,
      typing: false,
    }).run(ReadPermission.make({})),
  update: ($, message) => {
    const { language } = $.reads.app;
    const say = (note: string) =>
      $.evolve({ note: () => note }).run(Hush.make({}));

    return Message.match(message, {
      Allowed: ({ allowed }) => $.evolve({ allowed: () => allowed }),
      // The settings are left for the app, with another answer maybe.
      CameBack: () => $.run(ReadPermission.make({})),
      Forgot: ({ barcode }) =>
        $.evolve({ recent: Arr.filter((one) => one !== barcode) }),
      Found: ({ barcode, product }) =>
        $.evolve({ looking: Arr.filter((one) => one !== barcode) })
          .send(ScanSession, ScanSessionMessage.Added({ product }))
          .run(Feel.make({ how: "success" }).pipe(Command.asNoop)),
      Hushed: () => $.evolve({ note: () => null }),
      LeftTyping: () => $.evolve({ typing: false }),
      Missed: ({ barcode, unknown }) =>
        say(
          t(
            language,
            unknown ? "logging.scanner.unknown" : "logging.scanner.failed"
          )
        )
          .evolve({ looking: Arr.filter((one) => one !== barcode) })
          .run(Feel.make({ how: "warning" }).pipe(Command.asNoop)),
      NotTaken: () =>
        say(t(language, "logging.scanner.failed"))
          .evolve({ taking: false })
          .run(Feel.make({ how: "warning" }).pipe(Command.asNoop)),
      PressedAllow: () => $.run(AskPermission.make({})),
      PressedClose: () => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      PressedCompare: () => $.run(AppRoute.Session.push().pipe(Command.asNoop)),
      PressedNames: () => $.run(AppRoute.Products.push().pipe(Command.asNoop)),
      // A sheet cannot open over a screen that covers all: it takes its place.
      PressedPage: ({ barcode }) =>
        $.run(
          AppRoute.Product.replace({ search: { barcode } }).pipe(Command.asNoop)
        ),
      PressedSettings: () =>
        $.run(Linking.OpenSettings.make({}).pipe(Command.asNoop)),
      PressedTake: ({ itemId, name }) =>
        $.model.taking
          ? $.model
          : $.evolve({ taking: true }).run(
              TakeOffList.make({ itemId, name, person: $.reads.person }).pipe(
                Command.match({
                  onFailure: () => Message.NotTaken(),
                  onSuccess: () => Message.Took({ listed: itemId !== null }),
                })
              )
            ),
      PressedType: () => $.evolve({ typing: true }),
      Saw: ({ barcode }) => {
        const isKnown =
          Arr.contains([...$.model.looking, ...$.model.recent], barcode) ||
          Arr.some($.reads.products, (product) => product.barcode === barcode);

        return isKnown
          ? $.model
          : $.evolve({
              looking: Arr.append(barcode),
              recent: Arr.append(barcode),
            }).run(
              Forget.make({ barcode }),
              LookUp.make({ barcode, language }).pipe(
                Command.match({
                  onFailure: (error) =>
                    Message.Missed({
                      barcode,
                      unknown: Predicate.isTagged(error, "ProductUnknown"),
                    }),
                  onSuccess: (product) => Message.Found({ barcode, product }),
                })
              )
            );
      },
      Took: ({ listed }) =>
        say(
          t(
            language,
            listed ? "logging.scanner.checked" : "logging.scanner.added"
          )
        )
          .evolve({ taking: false })
          .run(Feel.make({ how: "success" }).pipe(Command.asNoop)),
    });
  },
  subscriptions: ({ model }) => [
    // The one way out of a refusal is the settings, which say nothing.
    model.allowed?.granted === false &&
      AppState.onChange((state) =>
        state === "active" ? Message.CameBack() : undefined
      ),
  ],
  view: (h, { allowed, looking, note, typing }) => {
    const { insets, language, scheme } = h.reads.app;
    const { overlay, radius, space } = theme(scheme);
    const { person, products } = h.reads;

    if (typing) {
      return TypeCode(h, {
        fallback: () => Unavailable(h, { onClose: Message.LeftTyping() }),
        onEmit: {
          Closed: () => Message.LeftTyping(),
          Entered: ({ barcode }) => Message.PressedPage({ barcode }),
        },
      });
    }

    if (allowed !== null && !allowed.granted) {
      return Permission(h, {
        canAskAgain: allowed.canAskAgain,
        onAllow: Message.PressedAllow(),
        onClose: Message.PressedClose(),
        onSettings: Message.PressedSettings(),
        onType: Message.PressedType(),
      });
    }

    const isShopping = h.props.mode === "shop";
    const entries = h.queries.outbox.pipe(
      AsyncResult.value,
      Option.match({ onNone: () => [], onSome: (outbox) => outbox.entries })
    );
    const items: readonly ShoppingItem[] = isShopping
      ? shownShopping({
          entries,
          person,
          sheet: AsyncResult.value(h.queries.sheet),
        }).items
      : [];
    const [last] = products;
    const idle = t(
      language,
      isShopping ? "logging.scanner.shopHint" : "logging.scanner.hint"
    );
    const line =
      last === undefined ? Option.none() : matchingItem(last.name, items);

    return h.view.style({ backgroundColor: overlay.camera, flex: 1 }).children(
      // Not behind another screen, where it would go on reading.
      allowed !== null &&
        !h.props.covered &&
        BarcodeCamera(h, {
          onBarcode: (barcode) => Message.Saw({ barcode }),
        }).style({ flex: 1 }),
      Reticle(
        h,
        note ??
          (Arr.isReadonlyArrayEmpty(looking)
            ? idle
            : t(language, "logging.scanner.looking"))
      ),
      h.view
        .style({
          flexDirection: "row",
          justifyContent: "space-between",
          left: space.lg,
          position: "absolute",
          right: space.lg,
          top: insets.top + 8,
        })
        .children(
          RoundButton(h, {
            dark: true,
            icon: "close",
            id: "close",
            label: t(language, "common.close"),
            onPress: Message.PressedClose(),
          }),
          Tap(h, { id: "names", onPress: Message.PressedNames() })
            .prop(
              "accessibilityLabel",
              t(language, "logging.scanner.searchByName")
            )
            .children(
              Glass(h, { dark: true, interactive: true })
                .style({
                  alignItems: "center",
                  borderRadius: radius.pill,
                  flexDirection: "row",
                  gap: 6,
                  minHeight: 44,
                  paddingHorizontal: space.lg,
                })
                .children(
                  Icon({
                    color: overlay.onGlass,
                    name: "search",
                    size: 16,
                    weight: "bold",
                  }),
                  Text(h, "label")
                    .style({ color: overlay.onGlass })
                    .children(t(language, "logging.scanner.search"))
                )
            )
        ),
      h.view
        .style({
          bottom: insets.bottom + 12,
          gap: space.md,
          left: 10,
          pointerEvents: "box-none",
          position: "absolute",
          right: 10,
        })
        .children(
          isShopping &&
            last !== undefined &&
            ShopCard(h, {
              line,
              onOpen: Message.PressedPage({ barcode: last.barcode }),
              onTake: Message.PressedTake({
                itemId: Option.match(line, {
                  onNone: () => null,
                  onSome: ({ id }) => id,
                }),
                name: last.name,
              }),
              product: last,
            }),
          h.view
            .style({
              alignItems: "center",
              flexDirection: "row",
              gap: space.sm,
              paddingHorizontal: 4,
              pointerEvents: "box-none",
            })
            .children(
              isShopping
                ? ToList(h, { items, onPress: Message.PressedClose() })
                : h.view.style({ flex: 1, pointerEvents: "none" }),
              Arr.isReadonlyArrayNonEmpty(products) &&
                Compare(h, { onPress: Message.PressedCompare(), products })
            )
        )
    );
  },
});
