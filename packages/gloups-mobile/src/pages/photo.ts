import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Dimensions from "@effect/ui-native/kit/Dimensions";
import { Image, type ImageURISource } from "@effect/ui-native/kit/Image";
import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { FindPhoto, imageOf, PhotoSource } from "#cards/FindPhoto";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { productPicture } from "#meals/product-picture";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Found: { key: Schema.String, photo: Schema.NullOr(PhotoSource) },
  Resized: { width: Schema.Finite },
  /** Stopped at this one, counted from 0. */
  Turned: { page: Schema.Int },
  PressedClose: {},
});

const WHITE = "#FFFFFF";

/**
 * The plate, as large as the screen allows, one photo to a page. A thumbnail
 * is enough to tell two meals apart and no help for arguing with a portion.
 */
export const PhotoPage = Native.component({
  name: "PhotoPage",
  props: Schema.Struct({
    ...AppRoute.routes.Photo.params,
    ...AppRoute.routes.Photo.search,
  }),
  model: Schema.Struct({
    /** Where each photo is, by its key. */
    found: Schema.Record(Schema.String, Schema.NullOr(PhotoSource)),
    page: Schema.Int,
    width: Schema.Finite,
  }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) => {
    const { photos = [] } = $.props;

    return $.set({ found: {}, page: 0, width: 0 }).run(
      ...Arr.map(photos, (key) =>
        FindPhoto.make({ key }).pipe(
          Command.map((photo) => Message.Found({ key, photo }))
        )
      )
    );
  },
  subscriptions: () => [
    Dimensions.onChange(({ window }) =>
      Message.Resized({ width: window.width })
    ),
  ],
  update: {
    Found: ($, { key, photo }) =>
      $.evolve({ found: (found) => ({ ...found, [key]: photo }) }),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    Resized: ($, { width }) => $.evolve({ width }),
    Turned: ($, { page }) => $.evolve({ page }),
  },
  view: (h, { found, page, width }) => {
    const { insets, language, scheme } = h.reads.app;
    const { overlay, radius, space } = theme(scheme);
    const { id, kind, photos = [] } = h.props;

    // A packaging is public photography: it opens without a session.
    const pictures: readonly {
      readonly key: string;
      readonly source: ImageURISource;
    }[] =
      kind === "product"
        ? [
            {
              key: id,
              source: { uri: productPicture({ barcode: id, whole: true }) },
            },
          ]
        : Arr.flatMap(photos, (key) => {
            const photo = found[key];

            return photo === undefined || photo === null
              ? []
              : [{ key, source: imageOf(photo) }];
          });
    const count = pictures.length;
    const several = count > 1;

    const pages = h.scroll
      .horizontal()
      .props({
        pagingEnabled: true,
        scrollEnabled: several,
        showsHorizontalScrollIndicator: false,
      })
      .style({ flex: 1 })
      .on("momentumScrollEnd", ({ x }) =>
        Message.Turned({ page: width === 0 ? 0 : Math.round(x / width) })
      )
      .children(
        Arr.map(pictures, ({ key, source }) =>
          Image(h, { resizeMode: "contain", source })
            .key(key)
            .style({ height: "100%", width })
        )
      );

    const top = h.view
      .style({
        flexDirection: "row",
        justifyContent: "space-between",
        left: space.lg,
        pointerEvents: "none",
        position: "absolute",
        right: space.lg,
        top: insets.top + space.sm,
      })
      .children(
        Glass(h, { dark: true })
          .style({
            alignItems: "center",
            borderRadius: 22,
            height: 44,
            justifyContent: "center",
            width: 44,
          })
          .children(
            Icon({ color: WHITE, name: "close", size: 17, weight: "bold" })
          ),
        several &&
          Glass(h, { dark: true })
            .style({
              borderRadius: radius.pill,
              justifyContent: "center",
              minHeight: 44,
              paddingHorizontal: space.lg,
            })
            .children(
              Text(h, "label")
                .style({ color: WHITE })
                .children(`${page + 1} / ${count}`)
            )
      );

    const dots = Glass(h, { dark: true })
      .style({
        alignItems: "center",
        alignSelf: "center",
        borderRadius: radius.pill,
        bottom: insets.bottom + 24,
        flexDirection: "row",
        gap: 7,
        height: 28,
        paddingHorizontal: space.md,
        pointerEvents: "none",
        position: "absolute",
      })
      .children(
        Arr.map(pictures, ({ key }, index) =>
          h.view.key(key).style({
            backgroundColor:
              index === page ? WHITE : "rgba(255, 255, 255, 0.5)",
            borderRadius: 4,
            height: 7,
            width: index === page ? 18 : 7,
          })
        )
      );

    return Tap(h, { id: "close", onPress: Message.PressedClose() })
      .prop("accessibilityLabel", t(language, "logging.photo.close"))
      .style({ backgroundColor: overlay.camera, flex: 1 })
      .children(
        count > 0
          ? pages
          : h.view
              .style({
                alignItems: "center",
                flex: 1,
                justifyContent: "center",
              })
              .children(
                ActivityIndicator(h, { props: { color: overlay.onGlass } })
              ),
        top,
        several && dots
      );
  },
});
