import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import { Modal } from "@effect/ui-native/kit/Modal";
import * as Native from "@effect/ui-native/Native";
import { Favorite, favoriteKcal } from "@gloups/domain/rules/favorite";
import { resized, Serving } from "@gloups/domain/rules/meal";
import { formatQuantity } from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { QuantityEditor } from "#cards/QuantityEditor";
import { formatCalories, formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { sheetTop } from "#kit/keyboard";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** What the server takes of a name. */
const MAX_TITLE = 200;

/** A food under a number that stays its own when another is taken out. */
const Line = Schema.Struct({ id: Schema.Int, serving: Serving });
type Line = typeof Line.Type;

const Message = UiSchema.TaggedEnum({
  Named: { title: Schema.String },
  Resized: { id: Schema.Int, quantity: Schema.Finite, unit: Schema.String },
  Removed: { id: Schema.Int },
  Saved: {},
  Closed: {},
});
type Message = typeof Message.Type;

export const FavoriteEditorEvents = UiSchema.TaggedEnum({
  Saved: { title: Schema.String, items: Schema.Array(Serving) },
  Closed: {},
});

const servingsOf = (lines: readonly Line[]) =>
  Arr.map(lines, ({ serving }) => serving);

const Food = (
  h: Look<Message>,
  {
    line: { id, serving },
    removable,
  }: { readonly line: Line; readonly removable: boolean }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const { name, portion } = serving;
  const { grams, kcal, quantity, unit } = portion;

  return h.view
    .key(String(id))
    .style({
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      gap: space.md,
      padding: space.lg,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          borderBottomColor: color.line,
          borderBottomWidth: hairline,
          flexDirection: "row",
          gap: 10,
          paddingBottom: space.md,
        })
        .children(
          Text(h, "body").style({ flex: 1 }).children(name),
          Text(h, "caption", "inkSecondary").children(
            formatQuantity(quantity, unit, language)
          ),
          Text(h, "bodyStrong").children(formatCalories(kcal, language))
        ),
      QuantityEditor(h, {
        key: String(id),
        onEmit: {
          Changed: ({ quantity: next, unit: said = unit }) =>
            Message.Resized({ id, quantity: next, unit: said }),
        },
        props: { grams, quantity, unit },
      }),
      removable &&
        Tap(h, { id: `remove:${id}`, onPress: Message.Removed({ id }) })
          .prop(
            "accessibilityLabel",
            t(language, "logging.favoriteEditor.removeLineLabel", { name })
          )
          .style({
            alignSelf: "flex-start",
            justifyContent: "center",
            minHeight: 44,
          })
          .children(
            Text(h, "meta", "danger").children(
              t(language, "logging.favoriteEditor.removeLine")
            )
          )
    );
};

/**
 * A favourite is a copy, and a copy can be retouched: a better name, a food
 * that was never part of it, a portion that has settled since. Every figure
 * follows its portion, so no model is asked.
 */
export const FavoriteEditor = Native.component({
  name: "FavoriteEditor",
  props: Schema.Struct({ favorite: Favorite }),
  model: Schema.Struct({ title: Schema.String, lines: Schema.Array(Line) }),
  message: Message,
  events: FavoriteEditorEvents,
  reads: { app: Ambient },
}).make({
  init: ($) => ({
    lines: Arr.map($.props.favorite.items, (serving, id) => ({ id, serving })),
    title: $.props.favorite.title,
  }),
  update: {
    Closed: ($) => $.emit(FavoriteEditorEvents.Closed()),
    Named: ($, { title }) => $.evolve({ title }),
    Removed: ($, { id }) =>
      $.evolve({ lines: Arr.filter((line) => line.id !== id) }),
    Resized: ($, { id, quantity, unit }) =>
      $.evolve({
        lines: Arr.map((line) =>
          line.id === id
            ? {
                ...line,
                serving: {
                  ...line.serving,
                  portion: resized(line.serving.portion, quantity, unit),
                },
              }
            : line
        ),
      }),
    Saved: ($) =>
      $.emit(
        FavoriteEditorEvents.Saved({
          items: servingsOf($.model.lines),
          title: Str.trim($.model.title),
        })
      ),
  },
  view: (h, { lines, title }) => {
    const { insets, language, os, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);
    const name = t(language, "logging.favoriteEditor.name");

    const field = h.input
      .value(title)
      .placeholder(name)
      .props({
        accessibilityLabel: name,
        maxLength: MAX_TITLE,
        placeholderTextColor: color.inkTertiary,
      })
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        minHeight: 52,
        paddingHorizontal: space.lg,
        ...font.bodyHeavy,
        color: color.ink,
        fontSize: 17,
      })
      .on("input", ({ value }) => Message.Named({ title: value }));

    const save = h.view
      .style({
        gap: space.sm,
        paddingBottom: insets.bottom + space.lg,
        paddingHorizontal: space.screen,
      })
      .children(
        Text(h, "caption", "inkSecondary")
          .style({ textAlign: "center" })
          .children(
            t(language, "logging.favoriteEditor.total", {
              kcal: formatKcal(favoriteKcal(servingsOf(lines)), language),
            })
          ),
        Button(h, {
          disabled: Str.isEmpty(Str.trim(title)),
          id: "save",
          label: t(language, "common.save"),
          onPress: Message.Saved(),
        })
      );

    return Modal(h, {
      animationType: "slide",
      navigationBarTranslucent: true,
      onRequestClose: Message.Closed(),
      presentationStyle: "pageSheet",
      statusBarTranslucent: true,
    }).children(
      KeyboardAvoidingView(h, {
        props: { enabled: os === "ios", offset: sheetTop(h.reads.app) },
        view: ({ root }) =>
          root(
            h.view.style({ backgroundColor: color.background, flex: 1 })
          ).children(
            Sheet(h, {
              children: [
                Scroll(h, { sheet: true })
                  .contentContainerStyle({
                    gap: space.md,
                    paddingBottom: 24,
                    paddingTop: space.sm,
                  })
                  .children(
                    field,
                    Arr.map(lines, (line) =>
                      Food(h, { line, removable: lines.length > 1 })
                    )
                  ),
                save,
              ],
              onClose: Message.Closed(),
              title: t(language, "logging.favoriteEditor.title"),
            })
          ),
      })
    );
  },
});
