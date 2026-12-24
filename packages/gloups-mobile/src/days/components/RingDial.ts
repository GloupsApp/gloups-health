import * as Animation from "@effect/ui-native/kit/Animation";
import { ring as COLOR } from "@gloups/ui/tokens";

import { Ring } from "#drawings/Ring";
import { DAY, MOVEMENT, SIZE as DRAWN } from "#drawings/ring-arcs";
import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { AnimatedNumber } from "#kit/AnimatedNumber";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import {
  centreWord,
  notchesOf,
  ringLabel,
  type Said,
  stepsText,
} from "../ring.ts";
import { HoldTap } from "./HoldTap.ts";

/** The side of the dial. The halo spills over it without moving anything. */
const SIZE = 2 * DAY.r + DAY.strokeWidth;
const SPILL = (DRAWN - SIZE) / 2;

/** Between a word and the ring around it. */
const CLEAR = 10;

/** What is written inside a ring cannot grow with the text: the ring does not. */
const RING_TEXT_SCALE = 1.2;

/** Smaller once the movement ring takes its share of the room. */
const figureSize = (isMoved: boolean, isLong: boolean) => {
  if (isMoved) {
    return isLong ? 22 : 28;
  }

  return isLong ? 28 : 34;
};

/** What movement earned, said for the time it is celebrated. */
const Badge = <Msg>(h: Look<Msg>, { language, ring }: Said) =>
  h.view
    .key("badge")
    .style({
      backgroundColor: COLOR.positive,
      borderRadius: theme(h.reads.app.scheme).radius.pill,
      marginTop: 3,
      paddingHorizontal: 7,
      paddingVertical: 1,
    })
    .pipe(
      Animation.style({ opacity: 1 }, Animation.timing({ duration: 200 }), {
        opacity: 0,
      })
    )
    .children(
      Text(h, "meta")
        .prop("maxFontSizeMultiplier", RING_TEXT_SCALE)
        .style({ color: COLOR.cardDeep, fontSize: 11, lineHeight: 14 })
        .children(`+${formatKcal(ring.bonusKcal, language)} cal`)
    );

const Centre = <Msg>(
  h: Look<Msg>,
  { cheering, said }: { readonly cheering: boolean; readonly said: Said }
) => {
  const { font, text } = theme(h.reads.app.scheme);
  const { language, ring, summary } = said;
  const kcal = ring.isOver ? summary.consumedKcal : summary.remainingKcal;
  const figure = formatKcal(kcal, language);
  const size = figureSize(ring.isMoved, figure.length > 3);
  const inner = ring.isMoved ? MOVEMENT : DAY;
  const width = 2 * (inner.r - inner.strokeWidth / 2 - CLEAR);
  const steps = ring.isMoved ? null : stepsText(said);
  const small = {
    ...text.caption,
    color: COLOR.inkDim,
    fontSize: 11,
    lineHeight: 14,
  };

  return h.view
    .style({
      alignItems: "center",
      bottom: 0,
      justifyContent: "center",
      left: (SIZE - width) / 2,
      position: "absolute",
      top: 0,
      width,
    })
    .children(
      AnimatedNumber(h, {
        key: "left",
        props: { value: kcal },
        view: ({ shown }) =>
          h.text
            .props({
              adjustsFontSizeToFit: true,
              maxFontSizeMultiplier: RING_TEXT_SCALE,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({
              ...font.displayHeavy,
              color: cheering ? theme("dark").color.positiveText : COLOR.ink,
              fontSize: size,
              lineHeight: Math.round(size * 1.2),
            })
            .children(formatKcal(shown, language)),
      }),
      h.text
        .props({
          adjustsFontSizeToFit: true,
          maxFontSizeMultiplier: RING_TEXT_SCALE,
          minimumFontScale: 0.55,
          numberOfLines: 1,
        })
        .style({ ...small, fontSize: 12, lineHeight: 15 })
        .children(centreWord(said)),
      cheering && Badge(h, said),
      !cheering &&
        steps !== null &&
        h.text
          .props({
            adjustsFontSizeToFit: true,
            maxFontSizeMultiplier: RING_TEXT_SCALE,
            minimumFontScale: 0.6,
            numberOfLines: 1,
          })
          .style(small)
          .children(steps)
    );
};

/** The ring with what is left of the day in its middle, as one button. */
export const RingDial = <Msg>(
  h: Look<Msg>,
  {
    cheering,
    cheers,
    onHold,
    onLift,
    onPress,
    said,
  }: {
    readonly said: Said;
    /** Whether what movement earned is being celebrated. */
    readonly cheering: boolean;
    /** How often it was: each time plays the pulse of the ring. */
    readonly cheers: number;
    readonly onHold: Msg;
    readonly onLift: Msg;
    readonly onPress: Msg;
  }
) => {
  const { ring, summary } = said;

  return HoldTap(h, { id: "ring", onHold, onLift, onPress })
    .props({
      accessibilityHint: t(said.language, "home.ring.hint"),
      accessibilityLabel: ringLabel(said),
    })
    .style({ height: SIZE, width: SIZE })
    .children(
      h.view
        .style({ left: -SPILL, position: "absolute", top: -SPILL })
        .children(
          Ring(h, {
            props: {
              ...ring.drawn,
              cheer: cheers,
              notches: notchesOf(summary),
              stale: ring.staleMinutes !== null,
            },
          })
        ),
      Centre(h, { cheering, said })
    );
};
