import * as Native from "@effect/ui-native/Native";

import { SourcesLink } from "#cards/SourcesLink";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { coveredBelow } from "#kit/keyboard";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { LARGEST } from "#kit/typography";
import * as Svg from "#native/Svg";

/** The field, for whoever has to focus it. */
export const Field = Native.ref("coach's field");

const SEND = 38;
/** Between the bar and what is under it. */
const MARGIN = 8;
/** From here down, the bar tells how many questions are left. */
const LOW = 2;

/** Who writes the answers, and where the figures come from. */
export const ByAi = <Msg>(h: Look<Msg>) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const { fill, row } = beside(h);

  return h.view
    .key("sources")
    .style({
      alignItems: "center",
      gap: space.sm,
      paddingHorizontal: space.xs,
      ...row,
    })
    .children(
      Text(h, "caption", "inkSecondary")
        .style({ fontSize: 12, ...fill })
        .children(t(language, "planning.coach.composer.byAi")),
      SourcesLink(h, { props: { look: "line" } })
    );
};

/**
 * The bar the person writes in, over the keyboard or the bottom of
 * the screen. In large text the page puts all but the field in the conversation,
 * which would have no height left.
 */
export const Composer = <Msg, R = never>(
  h: Look<Msg>,
  {
    above,
    blocked,
    draft,
    keyboard,
    maxLength,
    onSend,
    onType,
    remaining,
  }: {
    /** What goes over the field. */
    readonly above: Native.NoTextInput<Msg, R>;
    readonly draft: string;
    readonly maxLength: number;
    /** Nothing can be sent for now. */
    readonly blocked: boolean;
    /** How high the keyboard stands, null while it is hidden. */
    readonly keyboard: number | null;
    /** The questions left this week. Null without a limit. */
    readonly remaining: number | null;
    readonly onType: (text: string) => Msg;
    readonly onSend: Msg;
  }
) => {
  const { hairline, language, largeText, scheme } = h.reads.app;
  const { color, space, text } = theme(scheme);

  const covered = coveredBelow({ app: h.reads.app, keyboard: keyboard ?? 0 });

  return h.view
    .style({
      backgroundColor: color.background,
      borderTopColor: color.line,
      borderTopWidth: hairline,
      gap: 4,
      paddingBottom:
        keyboard === null ? Math.max(covered, MARGIN) : covered + MARGIN,
      paddingHorizontal: 12,
      paddingTop: space.sm,
    })
    .children(
      above,
      h.view
        .key("field")
        .style({
          alignItems: "flex-end",
          backgroundColor: color.card,
          borderRadius: 24,
          flexDirection: "row",
          gap: 8,
          paddingLeft: 16,
          paddingRight: 5,
          paddingVertical: 5,
        })
        .children(
          h.input
            .ref(Field)
            .value(draft)
            .placeholder(t(language, "planning.coach.composer.placeholder"))
            .props({
              accessibilityLabel: t(language, "planning.coach.composer.a11y"),
              maxFontSizeMultiplier: LARGEST.body,
              maxLength,
              multiline: true,
              placeholderTextColor: color.inkSecondary,
            })
            .style({
              ...text.body,
              color: color.ink,
              flex: 1,
              maxHeight: 120,
              minHeight: SEND,
              paddingBottom: 9,
              paddingTop: 9,
            })
            .on("input", ({ value }) => onType(value)),
          Tap(h, {
            dim: false,
            disabled: blocked,
            hitSlop: 4,
            id: "send",
            onPress: onSend,
          })
            .prop(
              "accessibilityLabel",
              t(language, "planning.coach.composer.send")
            )
            .style({
              alignItems: "center",
              backgroundColor: blocked ? color.track : color.primaryFill,
              borderRadius: 999,
              height: SEND,
              justifyContent: "center",
              width: SEND,
            })
            .children(
              Svg.Svg({
                height: 19,
                viewBox: [0, 0, 24, 24],
                width: 19,
              }).children(
                Svg.Path.props({
                  d: "M12 19V5M6 11l6-6 6 6",
                  fill: "none",
                  stroke: blocked ? color.inkSecondary : color.onPrimary,
                  strokeLinecap: "round",
                  strokeLinejoin: "round",
                  strokeWidth: 2.6,
                })
              )
            )
        ),
      !largeText && ByAi(h),
      // The whole count is in the menu: the field only warns when it runs low.
      remaining !== null &&
        remaining <= LOW &&
        Text(h, "caption", "inkSecondary")
          .style({ fontSize: 12, textAlign: "center" })
          .children(
            t(language, "planning.coach.composer.remaining", {
              count: remaining,
            })
          )
    );
};
