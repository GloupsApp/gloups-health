import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Keyboard from "@effect/ui-native/kit/Keyboard";
import * as Linking from "@effect/ui-native/kit/Linking";
import * as Native from "@effect/ui-native/Native";
import { SavedMe } from "@gloups/client/saved";
import { isValidBarcode } from "@gloups/domain/rules/product";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { ReadProduct } from "#catalogue/queries/ReadProduct";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Glass } from "#kit/Glass";
import { Icon, type IconName } from "#kit/Icon";
import { coveredBelow } from "#kit/keyboard";
import { arrive, makeRoom } from "#kit/motion";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import * as Meals from "#meals/commands";
import { FoundProduct } from "#meals/components/FoundProduct";
import { FILL, OverPicture } from "#meals/components/look";
import { PhotoConfirmation } from "#meals/components/PhotoConfirmation";
import { UsualMeals } from "#meals/components/UsualMeals";
import { Writing } from "#meals/components/Writing";
import { Told } from "#meals/log-known";
import { quotaLabel } from "#meals/quota";
import { analysesOf } from "#meals/saved";
import { SentSentence } from "#meals/SentSentence";
import * as Camera from "#native/PlateCamera";
import { Photos } from "#native/services/Photos";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";
import { returns } from "#sync/moments";

import { AppRoute } from "../routes.ts";

/**
 * Whether the sensor can measure from here. No figure: nobody aims a camera in
 * centimetres. Past sixty the depth turns to noise, under twenty the frame
 * holds nothing but the plate's middle.
 */
const Band = Schema.Literals(["none", "far", "near", "ok"]);
type Band = typeof Band.Type;

const bandOf = (cm: number): Band => {
  if (cm > 60) {
    return "far";
  }

  return cm < 20 ? "near" : "ok";
};

const BANDS = {
  far: { says: "logging.camera.distance.far", tone: "accent" },
  near: { says: "logging.camera.distance.near", tone: "accent" },
  none: { says: "logging.camera.distance.none", tone: null },
  ok: { says: "logging.camera.distance.ok", tone: "positive" },
} as const satisfies Record<Band, { says: string; tone: Tone | null }>;

const Permission = Schema.Struct({
  granted: Schema.Boolean,
  /** Once false, only the system's settings can allow the camera. */
  canAskAgain: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  Ticked: { at: PhoneTime },
  /** The app is back, maybe from the settings that allow the camera. */
  Returned: {},
  ReadPermission: { permission: Permission },
  PressedAllow: {},
  PressedSettings: {},
  PressedShoot: {},
  TookShot: { shot: Schema.NullOr(Camera.Shot) },
  PressedGallery: {},
  Retook: {},
  Confirmed: { uri: Schema.String, note: Schema.NullOr(Schema.String) },
  /** The meal is being read, under this name. */
  Asked: { mealId: Schema.String },
  FailedAsk: {},
  SawBarcode: { barcode: Schema.String },
  IgnoredBarcode: {},
  OpenedProduct: { barcode: Schema.String },
  Measured: { band: Band },
  ChangedKeyboard: { height: Schema.Finite },
  PressedWrite: {},
  PressedUsuals: {},
  PressedSearch: {},
  LoggedUsual: { told: Told },
  Wrote: { text: Schema.String },
  /** To log the meal by hand, from what was written so far. */
  WroteByHand: { text: Schema.String },
  /** To the sheet that describes a meal, with no camera. */
  PressedDescribe: {},
  LeftDrawer: {},
  PressedClose: {},
});
type Message = typeof Message.Type;

const plate = Native.ref("plate");

const reading = (
  permission: Effect.Effect<typeof Permission.Type, Native.DeviceError>
) =>
  permission.pipe(
    // A phone that cannot say is asked again by the person.
    Effect.orElseSucceed(() => ({ canAskAgain: true, granted: false })),
    Effect.map(({ canAskAgain, granted }) =>
      Message.ReadPermission({ permission: { canAskAgain, granted } })
    )
  );

const ReadPermission = Command.make("camera.readPermission", {}, () =>
  reading(Camera.permission)
);

const AskPermission = Command.make("camera.askPermission", {}, () =>
  reading(Camera.requestPermission)
);

const Shoot = Command.make("camera.shoot", {}, () =>
  Camera.takePicture(plate).pipe(
    Effect.map(({ depth, uri }) => ({ depth, uri })),
    // Nothing was taken: the shutter is ready again.
    Effect.orElseSucceed(() => null),
    Effect.map((shot) => Message.TookShot({ shot }))
  )
);

class PickPhoto extends Command.Service<PickPhoto>()("camera/PickPhoto", {
  success: Message,
}) {}

const PickPhotoLive = PickPhoto.toLayer(
  Effect.map(
    Photos,
    ({ pick }) =>
      () =>
        pick.pipe(
          Effect.orElseSucceed(() => null),
          Effect.map((uri) =>
            Message.TookShot({
              shot: uri === null ? null : { depth: null, uri },
            })
          )
        )
  )
);

const back = Router.Back.make({}).pipe(Command.asNoop);

/** The distance to the plate, as what to do about it. */
const Distance = (h: Look<Message>, band: Band) => {
  const { language, scheme } = h.reads.app;
  const { color, overlay, radius } = theme(scheme);
  const { says, tone } = BANDS[band];

  return Glass(h, { dark: true })
    .style({
      alignItems: "center",
      borderRadius: radius.pill,
      flexDirection: "row",
      gap: 7,
      minHeight: 36,
      paddingHorizontal: 14,
    })
    .children(
      h.view.style({
        backgroundColor: tone === null ? overlay.onGlassDim : color[tone],
        borderRadius: radius.pill,
        height: 8,
        width: 8,
      }),
      Text(h, "meta")
        .style({ color: overlay.onGlass })
        .children(t(language, says))
    );
};

/** What stands where the camera would, until the person allows it. */
const Refused = (h: Look<Message>, canAskAgain: boolean) => {
  const { insets, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.background,
      flex: 1,
      justifyContent: "center",
      paddingHorizontal: 32,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.surface,
          borderRadius: 26,
          height: 52,
          justifyContent: "center",
          width: 52,
        })
        .children(Icon({ color: color.accentText, name: "camera", size: 24 })),
      Heading(h, "heading")
        .style({ marginTop: space.md, textAlign: "center" })
        .children(t(language, "logging.camera.permissionTitle")),
      Text(h, "body", "inkSecondary")
        .style({ marginTop: space.sm, textAlign: "center" })
        .children(t(language, "logging.camera.permissionBody")),
      h.view
        .style({ alignSelf: "stretch", gap: space.sm, marginTop: space.xl })
        .children(
          // Refused for good, the system no longer asks: only its settings can.
          canAskAgain
            ? Button(h, {
                id: "allow",
                label: t(language, "logging.scanner.allow"),
                onPress: Message.PressedAllow(),
              })
            : Button(h, {
                id: "settings",
                label: t(language, "common.openSettings"),
                onPress: Message.PressedSettings(),
              }),
          Button(h, {
            icon: "keyboard",
            id: "describe",
            label: t(language, "logging.camera.writeInstead"),
            onPress: Message.PressedDescribe(),
            variant: "secondary",
          })
        ),
      Tap(h, { id: "close", onPress: Message.PressedClose() })
        .prop("accessibilityLabel", t(language, "common.close"))
        .style({
          left: space.screen,
          position: "absolute",
          top: insets.top + space.sm,
        })
        .children(
          Glass(h, { interactive: true })
            .style({
              alignItems: "center",
              borderRadius: 22,
              height: 44,
              justifyContent: "center",
              width: 44,
            })
            .children(
              Icon({
                color: color.ink,
                name: "close",
                size: 17,
                weight: "bold",
              })
            )
        )
    );
};

const Shutter = (h: Look<Message>, busy: boolean) => {
  const { language, scheme } = h.reads.app;

  return Tap(h, {
    id: "shoot",
    onPress: Message.PressedShoot(),
    state: { busy },
  })
    .prop("accessibilityLabel", t(language, "logging.camera.shoot"))
    .style({
      alignItems: "center",
      borderColor: "#FFFFFF",
      borderRadius: 38,
      borderWidth: 4,
      height: 76,
      justifyContent: "center",
      width: 76,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: "#FFFFFF",
          borderRadius: 30,
          height: 60,
          justifyContent: "center",
          width: 60,
        })
        .children(
          busy &&
            ActivityIndicator(h, {
              props: { color: theme(scheme).overlay.ink },
            })
        )
    );
};

/** One of the other ways in, side by side in a capsule. */
const Way = (
  h: Look<Message>,
  {
    expanded,
    icon,
    label,
    onPress,
    says,
    size,
  }: {
    readonly icon: IconName;
    readonly size: number;
    readonly says: string;
    readonly label: string;
    /** Whether what it opens is open, for one that opens something here. */
    readonly expanded?: boolean;
    readonly onPress: Message;
  }
) => {
  const { color, overlay } = theme(h.reads.app.scheme);
  const ink = expanded === true ? color.accent : overlay.onGlass;

  return Tap(h, {
    id: icon,
    onPress,
    ...(expanded !== undefined && { state: { expanded } }),
  })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      flex: 1,
      flexDirection: "row",
      gap: 6,
      justifyContent: "center",
      minHeight: 44,
    })
    .children(
      Icon({
        color: ink,
        name: icon,
        size,
        solid: expanded === true,
        ...(expanded !== undefined && { weight: "light" as const }),
      }),
      Text(h, "meta").style({ color: ink }).children(says)
    );
};

/**
 * Where a meal starts. The plate is the gesture this screen is for; the packet
 * answers for itself where it is read; a sentence, a usual meal and a search
 * are one press away, on the same view.
 */
const Page = Native.component({
  name: "CameraPage",
  props: Schema.Struct(AppRoute.routes.Camera.search),
  model: Schema.Struct({
    at: Schema.NullOr(PhoneTime),
    permission: Schema.NullOr(Permission),
    /** Whether a picture is being taken. */
    busy: Schema.Boolean,
    /** The shot they are still looking at: only their word has it read. */
    shot: Schema.NullOr(Camera.Shot),
    sending: Schema.Boolean,
    failed: Schema.Boolean,
    barcode: Schema.NullOr(Schema.String),
    /** The code they waved away: seen again, it must not come back. */
    ignored: Schema.NullOr(Schema.String),
    band: Band,
    writing: Schema.Boolean,
    usuals: Schema.Boolean,
    /** How much of the screen the keyboard takes. */
    keyboard: Schema.Finite,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    product: {
      query: ReadProduct,
      args: ({ model: { barcode }, reads }) =>
        barcode === null
          ? undefined
          : { barcode, language: reads.app.language },
      dropPrevious: true,
    },
  },
  children: () => ({
    writing: Component.child(Writing, {
      onEmit: {
        ByHand: ({ text }): Message => Message.WroteByHand({ text }),
        Cancelled: (): Message => Message.LeftDrawer(),
        Described: ({ text }): Message => Message.Wrote({ text }),
      },
    }),
  }),
}).make({
  init: ($) =>
    $.set({
      at: null,
      band: "none",
      barcode: null,
      busy: false,
      failed: false,
      ignored: null,
      keyboard: 0,
      permission: null,
      sending: false,
      shot: null,
      usuals: false,
      writing: false,
    }).run(ReadPermission.make({})),
  subscriptions: ({ model }) => [
    ticking((at) => Message.Ticked({ at })),
    model.writing &&
      Keyboard.onChange((keyboard) =>
        Message.ChangedKeyboard({ height: keyboard?.height ?? 0 })
      ),
    model.permission !== null &&
      !model.permission.granted &&
      Subscription.make(
        "camera/returns",
        returns.pipe(
          Stream.drop(1),
          Stream.map(() => Message.Returned())
        )
      ),
  ],
  update: {
    Asked: ($, { mealId }) =>
      $.run(
        AppRoute.Log.replace({
          search: { date: $.props.date, meal: mealId },
        }).pipe(Command.asNoop)
      ),
    ChangedKeyboard: ($, { height }) => $.evolve({ keyboard: height }),
    Confirmed: ($, { note, uri }) => {
      const { sending, shot } = $.model;

      return sending || shot === null
        ? $.model
        : $.evolve({ failed: false, sending: true }).run(
            Meals.AskMeal.make({
              date: $.props.date,
              evidence: { _tag: "Shot", depth: shot.depth, note, uri },
              language: $.reads.app.language,
              person: $.reads.person,
            }).pipe(
              Command.match({
                onFailure: () => Message.FailedAsk(),
                onSuccess: ({ mealId }) => Message.Asked({ mealId }),
              })
            )
          );
    },
    FailedAsk: ($) => $.evolve({ failed: true, sending: false }),
    IgnoredBarcode: ($) =>
      $.evolve({
        barcode: () => null,
        ignored: () => $.model.barcode,
      }).viewTransition(makeRoom($.reads.app)),
    LeftDrawer: ($) =>
      $.evolve({ keyboard: 0, writing: false }).run(
        Keyboard.Dismiss.make({}).pipe(Command.asNoop)
      ),
    LoggedUsual: ($, { told }) =>
      $.send(Toasts, ToastsMessage.Shown({ toast: told })).run(back),
    // The sensor speaks twice a second; only a change of band is drawn.
    Measured: ($, { band }) =>
      band === $.model.band ? $.model : $.evolve({ band: () => band }),
    OpenedProduct: ($, { barcode }) =>
      $.run(
        AppRoute.Product.push({ search: { barcode } }).pipe(Command.asNoop)
      ),
    PressedAllow: ($) => $.run(AskPermission.make({})),
    PressedClose: ($) => $.run(back),
    PressedDescribe: ($) =>
      $.run(
        AppRoute.Log.replace({ search: { date: $.props.date } }).pipe(
          Command.asNoop
        )
      ),
    PressedGallery: ($) => $.run(PickPhoto.make({})),
    PressedSearch: ($) => $.run(AppRoute.Products.push().pipe(Command.asNoop)),
    PressedSettings: ($) =>
      $.run(Linking.OpenSettings.make({}).pipe(Command.asNoop)),
    PressedShoot: ($) =>
      $.model.busy ? $.model : $.evolve({ busy: true }).run(Shoot.make({})),
    PressedUsuals: ($) => $.evolve({ usuals: (shown) => !shown }),
    PressedWrite: ($) => $.evolve({ writing: true }),
    ReadPermission: ($, { permission }) =>
      $.evolve({ permission: () => permission }),
    Retook: ($) =>
      $.evolve({
        band: () => "none" as const,
        barcode: () => null,
        failed: false,
        sending: false,
        shot: () => null,
      }),
    Returned: ($) => $.run(ReadPermission.make({})),
    // The camera says a code for as long as it sees it. A product logs now: a
    // past day keeps to the photo and the words.
    SawBarcode: ($, { barcode }) =>
      $.model.barcode !== null ||
      barcode === $.model.ignored ||
      $.props.date !== undefined ||
      !isValidBarcode(barcode)
        ? $.model
        : $.evolve({ barcode: () => barcode }).viewTransition(
            makeRoom($.reads.app)
          ),
    Ticked: ($, { at }) => $.evolve({ at: () => at }),
    TookShot: ($, { shot }) => $.evolve({ busy: false, shot: () => shot }),
    Wrote: ($, { text }) =>
      $.run(
        SentSentence.set(text),
        AppRoute.Log.replace({ search: { date: $.props.date } }).pipe(
          Command.asNoop
        )
      ),
    WroteByHand: ($, { text }) =>
      $.run(
        AppRoute.Manual.replace({
          search: {
            date: $.props.date,
            ...(text !== "" && { q: text }),
          },
        }).pipe(Command.asNoop)
      ),
  },
  view: (h, model) => {
    const { app } = h.reads;
    const { hairline, insets, language, scheme } = app;
    const { color, overlay, radius, space } = theme(scheme);
    const { date } = h.props;
    const { band, barcode, permission, shot, usuals, writing } = model;
    const analyses = analysesOf({ at: model.at, me: h.queries.me });

    if (shot !== null) {
      return PhotoConfirmation(h, {
        key: shot.uri,
        onEmit: {
          Closed: () => Message.PressedClose(),
          Confirmed: ({ note, uri }) => Message.Confirmed({ note, uri }),
          Retaken: () => Message.Retook(),
        },
        props: {
          failed: model.failed,
          remaining: analyses?.remaining ?? null,
          sending: model.sending,
          shot,
        },
      });
    }

    if (permission === null) {
      return h.view
        .style({
          alignItems: "center",
          backgroundColor: overlay.camera,
          flex: 1,
          justifyContent: "center",
        })
        .children(ActivityIndicator(h, { props: { color: color.accent } }));
    }

    if (!permission.granted) {
      return Refused(h, permission.canAskAgain);
    }

    const found = AsyncResult.matchWithError(h.queries.product, {
      onDefect: () => "unread" as const,
      onError: (error) =>
        Predicate.isTagged(error, "ProductUnknown")
          ? ("unknown" as const)
          : ("unread" as const),
      onInitial: () => "looking" as const,
      onSuccess: ({ value }) => value,
    });

    const top = h.view
      .style({
        gap: space.md,
        left: space.screen,
        position: "absolute",
        right: space.screen,
        top: insets.top + space.sm,
      })
      .children(
        h.view
          .style({ flexDirection: "row", justifyContent: "space-between" })
          .children(
            OverPicture(h, {
              icon: { name: "close", size: 17, weight: "bold" },
              id: "close",
              label: t(language, "common.close"),
              onPress: Message.PressedClose(),
            }),
            OverPicture(h, {
              icon: { name: "photo", size: 17 },
              id: "gallery",
              label: t(language, "logging.camera.pickPhoto"),
              onPress: Message.PressedGallery(),
              says: t(language, "logging.camera.gallery"),
              style: "meta",
            })
          ),
        !writing &&
          h.view.style({ alignItems: "center" }).children(
            barcode === null
              ? Distance(h, band)
              : FoundProduct(h, {
                  found,
                  onDismiss: Message.IgnoredBarcode(),
                  onOpen: Message.OpenedProduct({ barcode }),
                })
          )
      );

    const divider = h.view.style({
      backgroundColor: overlay.onGlassDim,
      height: 22,
      width: hairline,
    });

    const ways = Glass(h, { dark: true })
      .style({
        alignItems: "center",
        borderRadius: 26,
        flexDirection: "row",
        minHeight: 52,
        paddingHorizontal: 4,
      })
      .children(
        Way(h, {
          icon: "keyboard",
          label: t(language, "logging.camera.describeLabel"),
          onPress: Message.PressedWrite(),
          says: t(language, "logging.camera.describe"),
          size: 16,
        }),
        date === undefined && [
          divider.key("before-usuals"),
          Way(h, {
            expanded: usuals,
            icon: "star",
            label: t(
              language,
              usuals ? "logging.camera.hideHabits" : "logging.camera.showHabits"
            ),
            onPress: Message.PressedUsuals(),
            says: t(language, "logging.camera.habits"),
            size: 15,
          }).key("usuals"),
          divider.key("before-search"),
          // The packaging is not always to hand, and a name is enough.
          Way(h, {
            icon: "search",
            label: t(language, "logging.scanner.searchByName"),
            onPress: Message.PressedSearch(),
            says: t(language, "logging.scanner.search"),
            size: 16,
          }).key("search"),
        ]
      );

    const quota = analyses === null ? null : quotaLabel(analyses, language);

    const drawer = h.view
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.sheet,
        marginHorizontal: -space.sm,
        paddingBottom: space.lg,
        paddingHorizontal: space.lg,
        paddingTop: space.xs,
      })
      .children(h.children.writing());

    // The usual meals, a panel of their own over the capsule.
    const panel = h.view
      .key("panel")
      .pipe(arrive(app))
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        marginHorizontal: -space.sm,
        overflow: "hidden",
        paddingLeft: space.lg,
        paddingVertical: space.xs,
      })
      .children(
        UsualMeals(h, {
          onEmit: { Logged: ({ told }) => Message.LoggedUsual({ told }) },
          props: { as: "panel" },
        })
      );

    const bottom = h.view
      .style({
        // The drawer rides on the keyboard rather than being covered by it.
        bottom: coveredBelow({ app, keyboard: model.keyboard }) + space.sm,
        gap: space.md,
        left: space.screen,
        position: "absolute",
        right: space.screen,
      })
      .children(
        writing
          ? drawer
          : [
              h.view
                .key("shutter")
                .style({
                  alignItems: "center",
                  gap: space.md,
                  marginBottom: space.sm,
                })
                .children(
                  quota !== null &&
                    Text(h, "caption")
                      .style({
                        color: "#FFFFFF",
                        textShadowColor: "rgba(0, 0, 0, 0.6)",
                        textShadowRadius: 6,
                      })
                      .children(quota),
                  Shutter(h, model.busy)
                ),
              usuals && panel,
              ways.key("ways"),
            ]
      );

    return h.view.style({ backgroundColor: overlay.camera, flex: 1 }).children(
      Camera.PlateCamera(h, {
        onBarcode: (seen) => Message.SawBarcode({ barcode: seen }),
        onDistance: (cm) => Message.Measured({ band: bandOf(cm) }),
      })
        .ref(plate)
        .style({ flex: 1 }),
      top,
      writing &&
        Tap(h, { id: "scrim", onPress: Message.LeftDrawer() })
          .prop("accessibilityLabel", t(language, "logging.camera.backToPhoto"))
          .style({ ...FILL, backgroundColor: overlay.scrim }),
      bottom
    );
  },
});

export const CameraPage = Page.pipe(
  Component.provide([Meals.layer, PickPhotoLive])
);
