import * as Animation from "@effect/ui-native/kit/Animation";
import type { DaySummary } from "@gloups/domain/rules/day";

import { formatKcal } from "#format/format";
import { dateFormat } from "#i18n/format";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { spring } from "#kit/motion";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { CoachButton } from "../../cards/CoachButton.ts";
import { partOf } from "../ring.ts";
import { JournalButton } from "./JournalButton.ts";

/** How far the large title scrolls before the bar takes its place. */
export const TITLE_GONE = 64;

/** The height of the bar, below the clock. */
export const BAR = 52;

/** The date, then the large title with the journal and the coach on its row. */
export const TodayTitle = <Msg>(
  h: Look<Msg>,
  { now }: { readonly now: number | null }
) => {
  const { language, locale, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const long = dateFormat(
    { day: "numeric", month: "long", weekday: "long" },
    locale
  );

  return h.view.style({ paddingHorizontal: space.screen }).children(
    Eyebrow(h).children(now === null ? " " : long.format(now)),
    h.view
      .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
      .children(
        Heading(h, "title")
          .props({
            adjustsFontSizeToFit: true,
            minimumFontScale: 0.6,
            numberOfLines: 1,
          })
          .style({ flex: 1 })
          .children(t(language, "home.today.title")),
        JournalButton(h, { key: "title" }),
        CoachButton(h, { key: "title" })
      )
  );
};

/** The shape of the day while it is read for the first time. */
export const TodaySkeleton = <Msg>(h: Look<Msg>) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const card = h.view.style({
    backgroundColor: color.card,
    borderRadius: radius.card,
    marginHorizontal: space.screen,
  });

  return h.view
    .props({
      accessibilityLabel: t(language, "home.today.loading"),
      accessible: true,
    })
    .children(
      card.style({ height: 264, marginTop: space.md }),
      h.view.style({
        backgroundColor: color.track,
        borderRadius: 6,
        height: 12,
        marginHorizontal: 2 * space.screen,
        marginTop: 28,
        width: 90,
      }),
      card.style({ height: 128, marginTop: space.sm })
    );
};

const SIDE = 26;
const LINE = 5;
const R = (SIDE - LINE) / 2;
const AROUND = 2 * Math.PI * R;

/** The day's ring, no larger than a word. */
const Dial = <Msg>(h: Look<Msg>, eaten: number) => {
  const { accent } = theme(h.reads.app.scheme).color;
  const circle = Svg.Circle.props({
    cx: SIDE / 2,
    cy: SIDE / 2,
    fill: "none",
    r: R,
    stroke: accent,
    strokeWidth: LINE,
  });

  return Svg.Svg({ height: SIDE, width: SIDE }).children(
    Svg.G.children(
      circle.key("track").props({ strokeOpacity: 0.18 }),
      eaten > 0 &&
        circle.key("eaten").props({
          rotate: [-90, SIDE / 2, SIDE / 2],
          strokeDasharray: [AROUND * eaten, AROUND],
          strokeLinecap: "round",
        })
    )
  );
};

/**
 * Where the large title was, once it has scrolled away: the journal, what is
 * left of the day in a capsule that brings the top back, and the coach.
 */
export const TodayBar = <Msg>(
  h: Look<Msg>,
  {
    isShown,
    onTop,
    summary: { budgetKcal, consumedKcal, remainingKcal },
  }: {
    readonly isShown: boolean;
    readonly summary: DaySummary;
    readonly onTop: Msg;
  }
) => {
  const { app } = h.reads;
  const { hairline, insets, language, scheme } = app;
  const { color, space } = theme(scheme);
  const height = insets.top + BAR;
  const isOver = remainingKcal < 0;
  const kcal = formatKcal(Math.abs(remainingKcal), language);

  return h.view
    .key("bar")
    .props({
      accessibilityElementsHidden: !isShown,
      importantForAccessibility: isShown ? "auto" : "no-hide-descendants",
    })
    .style({
      alignItems: "center",
      // Opaque: the day must never read through it.
      backgroundColor: color.background,
      borderBottomColor: color.line,
      borderBottomWidth: hairline,
      flexDirection: "row",
      height,
      justifyContent: "space-between",
      left: 0,
      paddingHorizontal: space.screen,
      paddingTop: insets.top,
      pointerEvents: isShown ? "box-none" : "none",
      position: "absolute",
      right: 0,
      top: 0,
    })
    .pipe(
      // It slides: glass that fades in is never drawn.
      Animation.style(
        { transform: [{ translateY: isShown ? 0 : -height - 1 }] },
        spring(app, "settle")
      )
    )
    .children(
      JournalButton(h, { key: "bar" }),
      Tap(h, { id: "top", onPress: onTop })
        .props({
          accessibilityHint: t(language, "home.today.compact.hint"),
          accessibilityLabel: t(
            language,
            isOver
              ? "home.today.compact.overLabel"
              : "home.today.compact.leftLabel",
            { kcal }
          ),
        })
        .style({ flexShrink: 1 })
        .children(
          Glass(h, { fallback: color.card, interactive: true })
            .style({
              alignItems: "center",
              borderRadius: 22,
              flexDirection: "row",
              flexShrink: 1,
              gap: 8,
              height: 44,
              paddingLeft: 9,
              paddingRight: 16,
            })
            .children(
              Dial(h, partOf({ part: consumedKcal, whole: budgetKcal })),
              Text(h, "label")
                .props({
                  adjustsFontSizeToFit: true,
                  maxFontSizeMultiplier: 1.3,
                  minimumFontScale: 0.6,
                  numberOfLines: 1,
                })
                .style({ flexShrink: 1 })
                .children(
                  t(
                    language,
                    isOver
                      ? "home.today.compact.over"
                      : "home.today.compact.left",
                    { kcal }
                  )
                )
            )
        ),
      CoachButton(h, { key: "bar" })
    );
};
