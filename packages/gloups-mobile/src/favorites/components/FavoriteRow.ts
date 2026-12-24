import * as Native from "@effect/ui-native/Native";
import { PinnedFavorite } from "@gloups/domain/Kitchen/Favorites.state";
import { favoriteKcal } from "@gloups/domain/rules/favorite";
import type { Language } from "@gloups/domain/rules/language";
import { formatQuantity } from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatCalories, formatGrams, formatKcal } from "#format/format";
import { MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Icon } from "#kit/Icon";
import { SwipeRow } from "#kit/SwipeRow";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  Toggled: {},
  PressedLog: {},
  PressedEdit: {},
  PressedRemove: {},
});
type Message = typeof Message.Type;

export const FavoriteRowEvents = UiSchema.TaggedEnum({
  Logged: {},
  Edited: {},
  Removed: {},
});

const act = (name: string): Message =>
  name === "edit" ? Message.PressedEdit() : Message.PressedRemove();

/** A food reads as its portion, a meal as how many foods it holds. */
const detailOf = (
  { items, kind }: PinnedFavorite,
  language: Language
): string => {
  if (kind === "food") {
    return Option.match(Arr.head(items), {
      onNone: () => "",
      onSome: ({ portion: { quantity, unit } }) =>
        formatQuantity(quantity, unit, language),
    });
  }

  return t(
    language,
    items.length === 1
      ? "account.favorites.itemsOne"
      : "account.favorites.itemsOther",
    { count: items.length }
  );
};

const Foods = <Msg>(h: Look<Msg>, { items }: PinnedFavorite) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view.style({ gap: 3 }).children(
    Arr.map(
      Arr.filter(items, ({ hidden }) => !hidden),
      ({ name, portion }, index) =>
        h.view
          .key(String(index))
          .style({ flexDirection: "row", gap: space.sm })
          .children(
            Text(h, "caption", "inkSecondary")
              .prop("numberOfLines", 1)
              .style({ flex: 1 })
              .children(name),
            Text(h, "caption", "inkSecondary").children(
              formatCalories(portion.kcal, language)
            )
          )
    )
  );
};

const MacroGrams = <Msg>(h: Look<Msg>, { items }: PinnedFavorite) => {
  const { language, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);

  return h.view
    .style({
      columnGap: space.md,
      flexDirection: "row",
      flexWrap: "wrap",
      rowGap: space.xs,
    })
    .children(
      Arr.map(MACROS, ({ key, label }) =>
        h.view
          .key(key)
          .style({ alignItems: "center", flexDirection: "row", gap: 5 })
          .children(
            h.view.style({
              backgroundColor: color[key],
              borderRadius: 3,
              height: 12,
              width: 6,
            }),
            Text(h, "caption", "inkSecondary").children(
              `${label(language)} `,
              h.text
                .style({ ...font.bodyHeavy, color: color.ink })
                .children(
                  formatGrams(
                    Num.sumAll(
                      Arr.map(items, ({ portion }) => portion[`${key}G`])
                    )
                  )
                )
            )
          )
      )
    );
};

/** What the row holds once open: its foods, its figures, and what can be done. */
const Details = (h: Look<Message>, favorite: PinnedFavorite) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const { kind, title } = favorite;

  return h.view.style({ gap: space.sm, marginTop: space.sm }).children(
    kind === "meal" && Foods(h, favorite),
    MacroGrams(h, favorite),
    Button(h, {
      id: "logToday",
      label: t(language, "account.favorites.logToday"),
      onPress: Message.PressedLog(),
      size: "compact",
    })
      .prop(
        "accessibilityLabel",
        t(language, "account.favorites.logName", { title })
      )
      .style({ marginTop: space.xs }),
    h.view.style({ flexDirection: "row", gap: 6 }).children(
      Button(h, {
        id: "edit",
        label: t(language, "account.favorites.edit"),
        onPress: Message.PressedEdit(),
        size: "compact",
        variant: "secondary",
      })
        .prop(
          "accessibilityLabel",
          t(language, "account.favorites.editName", { title })
        )
        .style({ flex: 1 }),
      Button(h, {
        id: "remove",
        label: t(language, "account.favorites.remove"),
        onPress: Message.PressedRemove(),
        size: "compact",
        variant: "danger",
      })
        .prop(
          "accessibilityLabel",
          t(language, "account.favorites.removeName", { title })
        )
        .style({ flex: 1 })
    )
  );
};

/** The favourite in one line, which opens it. */
const Summary = (
  h: Look<Message>,
  {
    favorite,
    open,
  }: { readonly favorite: PinnedFavorite; readonly open: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);
  const { items, kind, title } = favorite;
  const total = favoriteKcal(items);
  const detail = detailOf(favorite, language);
  const calories = formatCalories(total, language);

  return Tap(h, {
    id: "open",
    onPress: Message.Toggled(),
    state: { expanded: open },
  })
    .on("accessibilityAction", ({ actionName }) => act(actionName))
    .props({
      accessibilityActions: [
        { label: t(language, "account.favorites.edit"), name: "edit" },
        { label: t(language, "account.favorites.remove"), name: "remove" },
      ],
      accessibilityLabel: t(
        language,
        open ? "account.favorites.rowHide" : "account.favorites.rowShow",
        { kcal: formatKcal(total, language), title }
      ),
    })
    .style({
      alignItems: "center",
      flex: 1,
      flexDirection: "row",
      gap: 10,
      minHeight: 44,
    })
    .children(
      kind === "meal" && DishArt(h, { radius: radius.tile, size: 44, title }),
      h.view
        .style({ flex: 1 })
        .children(
          Text(h, "bodyStrong").prop("numberOfLines", 2).children(title),
          Text(h, "caption", "inkSecondary").children(
            detail === "" ? calories : `${calories} · ${detail}`
          )
        ),
      h.view
        .style({ transform: [{ rotate: open ? "180deg" : "0deg" }] })
        .children(
          Icon({
            color: color.inkSecondary,
            name: "chevronDown",
            size: 13,
            weight: "bold",
          })
        )
    );
};

/**
 * A favourite, which opens in place: four figures on every row is four figures
 * nobody reads. A swipe to the left offers to edit it or take it off, as the
 * open row does.
 */
export const FavoriteRow = Native.component({
  name: "FavoriteRow",
  props: Schema.Struct({ favorite: PinnedFavorite, first: Schema.Boolean }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  events: FavoriteRowEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ open: false }),
  update: {
    PressedEdit: ($) => $.emit(FavoriteRowEvents.Edited()),
    PressedLog: ($) => $.emit(FavoriteRowEvents.Logged()),
    PressedRemove: ($) => $.emit(FavoriteRowEvents.Removed()),
    Toggled: ($) => $.evolve({ open: (open) => !open }),
  },
  view: (h, { open }) => {
    const { hairline, language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { favorite, first } = h.props;
    const { title } = favorite;

    const row = h.view
      .style({ backgroundColor: color.card, paddingLeft: space.md })
      .children(
        h.view
          .style({
            borderTopColor: color.line,
            borderTopWidth: first ? 0 : hairline,
            paddingRight: space.md,
            paddingVertical: 10,
          })
          .children(
            h.view
              .style({
                alignItems: "center",
                flexDirection: "row",
                gap: space.sm,
              })
              .children(
                Summary(h, { favorite, open }),
                !open &&
                  Tap(h, {
                    hitSlop: 6,
                    id: "log",
                    onPress: Message.PressedLog(),
                  })
                    .prop(
                      "accessibilityLabel",
                      t(language, "account.favorites.logName", { title })
                    )
                    .style({
                      justifyContent: "center",
                      minHeight: 44,
                      paddingHorizontal: space.xs,
                    })
                    .children(
                      Text(h, "label", "accentText").children(
                        t(language, "account.favorites.log")
                      )
                    )
              ),
            open && Details(h, favorite)
          )
      );

    return SwipeRow(h, {
      onEmit: { Picked: ({ name }) => act(name) },
      props: {
        actions: [
          {
            accessibilityLabel: t(language, "account.favorites.editName", {
              title,
            }),
            fill: "surface",
            label: t(language, "account.favorites.edit"),
            name: "edit",
          },
          {
            accessibilityLabel: t(language, "account.favorites.removeName", {
              title,
            }),
            fill: "danger",
            icon: "trash",
            label: t(language, "account.favorites.remove"),
            name: "remove",
          },
        ],
      },
      slots: { row },
    });
  },
});
