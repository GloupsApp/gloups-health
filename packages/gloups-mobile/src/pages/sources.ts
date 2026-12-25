import * as Linking from "@effect/ui-native/kit/Linking";
import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { lineStyle } from "#days/components/Disclosure";
import { type Figure, pageOf, SECTIONS, siteOf } from "#format/sources";
import { t } from "#i18n/index";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Intro } from "#kit/Intro";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedSource: { url: Schema.String },
});
type Message = typeof Message.Type;

/** What a figure is, in plain words, then every page it was read on. */
const Entry = (
  h: Look<Message>,
  { figure, isFirst }: { readonly figure: Figure; readonly isFirst: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);
  const { key, ours, sources, title, words } = figure;

  return h.view
    .key(key)
    .style({ ...lineStyle(h, { isFirst }), gap: 4, paddingVertical: 14 })
    .children(
      Text(h, "bodyStrong").children(title(language)),
      Text(h, "label", "inkSecondary")
        .style(font.body)
        .children(words(language)),
      Arr.map(sources, (id) => {
        const { name, url } = pageOf({ id, language });

        return Tap(h, {
          id: `${key}:${id}`,
          onPress: Message.PressedSource({ url }),
        })
          .key(id)
          .props({
            accessibilityHint: t(language, "details.sources.linkHint"),
            accessibilityLabel: t(language, "details.sources.link", {
              name,
              site: siteOf(url),
            }),
            role: "link",
          })
          .style({
            alignItems: "center",
            flexDirection: "row",
            gap: space.sm,
            minHeight: 44,
          })
          .children(
            Text(h, "label", "accentText").style({ flex: 1 }).children(name),
            Icon({
              color: color.accentText,
              name: "external",
              size: 14,
              weight: "bold",
            })
          );
      }),
      ours &&
        Text(h, "caption", "inkSecondary")
          .style({ fontStyle: "italic" })
          .children(t(language, "details.sources.choice"))
    );
};

/** Where every figure comes from, with nothing folded: a reader looks for a word. */
export const SourcesPage = Native.component({
  name: "SourcesPage",
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedSource: ($, { url }) =>
      $.run(Linking.Open.make({ url }).pipe(Command.asNoop)),
  },
  view: (h) => {
    const { language, os, scheme } = h.reads.app;
    const { space } = theme(scheme);

    return Sheet(h, {
      children: Scroll(h, { sheet: true }).children(
        h.view.style({ gap: space.xl, paddingTop: space.xs }).children(
          Intro(h, {
            title: t(language, "details.sources.title"),
            words: t(language, "details.sources.notMedical"),
          }),
          Arr.map(SECTIONS, ({ figures, key }) =>
            h.view
              .key(key)
              .style({ gap: 6 })
              .children(
                Eyebrow(h)
                  .style({ paddingHorizontal: space.lg })
                  .children(t(language, `details.sources.sections.${key}`)),
                Group(h).children(
                  Arr.map(
                    // Without a watch to connect, none is promised.
                    Arr.filter(
                      figures,
                      ({ needsWatch }) => !needsWatch || os === "ios"
                    ),
                    (figure, index) =>
                      Entry(h, { figure, isFirst: index === 0 })
                  )
                )
              )
          )
        )
      ),
      onClose: Message.PressedClose(),
    });
  },
});
