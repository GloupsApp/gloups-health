import * as Css from "@effect/ui-native/kit/Css";
import * as Native from "@effect/ui-native/Native";
import { DaySummary, HungerLevel } from "@gloups/domain/rules/day";
import { ring as COLOR } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatGrams, formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { AppRoute } from "../../routes.ts";
import { Celebrate, FeelHold } from "../commands.ts";
import { doorOf, peekText, ringOf, type Said } from "../ring.ts";
import { MacroGauges } from "./MacroGauges.ts";
import { RingDial } from "./RingDial.ts";
import { RingTerms } from "./RingTerms.ts";

const Props = Schema.Struct({
  summary: DaySummary,
  /** The day, `YYYY-MM-DD`. */
  date: Schema.String,
  /** What an old reading of Health is told by. */
  now: Schema.Int,
  /** When Health was last read, null if it never was. */
  readAt: Schema.NullOr(Schema.Int),
});
type Props = typeof Props.Type;

const Message = UiSchema.TaggedEnum({
  Raised: {},
  Celebrated: { celebrates: Schema.Boolean },
  Cheered: {},
  Held: {},
  Lifted: {},
  PressedActivity: {},
  PressedMacro: { key: Schema.String },
  PressedMeals: {},
  Answered: { level: HungerLevel },
});
type Message = typeof Message.Type;

export const CalorieRingEvents = UiSchema.TaggedEnum({
  /** The day's meals are asked for: they are lower on the page. */
  Meals: {},
  /** How hungry the day was. */
  Hunger: { level: HungerLevel },
});

const ringIn = ({ now, readAt, summary }: Props) =>
  ringOf({ now, readAt, summary });

const celebrate = ({ date }: Props) =>
  Celebrate.make({ date }).pipe(
    Command.map((celebrates) => Message.Celebrated({ celebrates }))
  );

/** How long what movement earned stays said. */
const Cheer = Command.make("CalorieRing.cheer", {}, () =>
  Effect.as(Effect.sleep("2200 millis"), Message.Cheered())
);

const CARD = Css.backgroundImage(
  `linear-gradient(to bottom right, ${COLOR.cardTop} 0%, ${COLOR.cardDeep} 60%, ${COLOR.cardDeep} 100%)`
);

/** Grams of alcohol to calories. */
const KCAL_PER_G = 7;

/** A block of the card, under a hairline. */
const Block = <Msg>(h: Look<Msg>) =>
  h.view.style({
    borderTopColor: COLOR.line,
    borderTopWidth: h.reads.app.hairline,
  });

/**
 * Alcohol carries calories no macro holds: counted in what was eaten, and said
 * here so that the gauges and the total can be reconciled.
 */
const Alcohol = <Msg>(h: Look<Msg>, { alcoholG }: DaySummary) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const kcal = formatKcal(alcoholG * KCAL_PER_G, language);

  return Block(h)
    .props({
      accessibilityLabel: t(language, "home.ring.alcohol.label", {
        grams: Math.round(alcoholG),
        kcal,
      }),
      accessible: true,
    })
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: 8,
      marginTop: space.md,
      paddingTop: space.md,
    })
    .children(
      h.view.style({
        backgroundColor: COLOR.alcohol,
        borderRadius: 4,
        height: 8,
        width: 8,
      }),
      Text(h, "meta")
        .style({ color: COLOR.ink })
        .children(t(language, "home.ring.alcohol.title")),
      Text(h, "caption")
        .prop("numberOfLines", 1)
        .style({ color: COLOR.inkDim, flex: 1 })
        .children(t(language, "home.ring.alcohol.outside")),
      Text(h, "meta")
        .style({ color: COLOR.ink })
        .children(formatGrams(alcoholG)),
      Text(h, "caption").style({ color: COLOR.inkDim }).children(`${kcal} cal`)
    );
};

const DOT: Readonly<Record<HungerLevel, string>> = {
  hungry: COLOR.arcEnd,
  ok: COLOR.positive,
  veryHungry: COLOR.over,
};

/**
 * The question a scale cannot answer, asked once, in the evening, when the day
 * can be judged. Three answers rather than ten: what makes people stop
 * answering is the asking, not the precision.
 */
const Hunger = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { radius, space } = theme(scheme);

  return Block(h)
    .style({ gap: space.sm, marginTop: space.md, paddingTop: space.md })
    .children(
      Text(h, "label")
        .style({ color: COLOR.ink })
        .children(t(language, "home.ring.hunger.question")),
      h.view.style({ flexDirection: "row", gap: space.sm }).children(
        Arr.map(HungerLevel.literals, (level) => {
          const answer = t(language, `home.ring.hunger.${level}`);

          return Tap(h, {
            id: `hunger:${level}`,
            onPress: Message.Answered({ level }),
          })
            .prop("accessibilityLabel", answer)
            .style({
              alignItems: "center",
              backgroundColor: COLOR.line,
              borderRadius: radius.pill,
              flex: 1,
              flexDirection: "row",
              gap: 6,
              justifyContent: "center",
              minHeight: 44,
            })
            .children(
              h.view.style({
                backgroundColor: DOT[level],
                borderRadius: 4,
                height: 8,
                width: 8,
              }),
              Text(h, "meta")
                .props({ adjustsFontSizeToFit: true, numberOfLines: 1 })
                .style({ color: COLOR.ink, flexShrink: 1 })
                .children(answer)
            );
        })
      )
    );
};

/** The one way to the whole addition behind the goal. */
const Door = (h: Look<Message>, said: Said) => {
  const { space } = theme(h.reads.app.scheme);
  const { color, line, note } = doorOf(said);

  return Block(h)
    .style({ marginTop: space.md })
    .children(
      Tap(h, { id: "door", onPress: Message.PressedActivity() })
        .prop("accessibilityLabel", note === null ? line : `${line}. ${note}`)
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: 6,
          minHeight: 44,
        })
        .children(
          h.view
            .style({ flex: 1, paddingVertical: note === null ? 0 : space.xs })
            .children(
              Text(h, "meta").style({ color }).children(line),
              note !== null &&
                Text(h, "caption").style({ color: COLOR.inkDim }).children(note)
            ),
          Icon({
            color: COLOR.inkDim,
            name: "chevron",
            size: 13,
            weight: "bold",
          })
        )
    );
};

/** Over the ring while the finger holds it. */
const Peek = <Msg>(h: Look<Msg>, said: Said) =>
  h.view
    .style({
      backgroundColor: COLOR.ink,
      borderRadius: theme(h.reads.app.scheme).radius.tile,
      left: 0,
      maxWidth: 240,
      paddingHorizontal: 12,
      paddingVertical: 9,
      pointerEvents: "none",
      position: "absolute",
      top: -8,
    })
    .children(
      Text(h, "caption")
        .style({ color: COLOR.cardDeep })
        .children(peekText(said))
    );

/**
 * The day as one card, and one question: how much of the goal is left. The
 * tint is what was eaten, green is what the watch added past the usual day,
 * and a notch a meal says when the day was eaten, not only how much. Where the
 * goal comes from is a door at the bottom, not an equation spread over what
 * people look at twenty times a day.
 */
export const CalorieRing = Native.component({
  name: "CalorieRing",
  props: Props,
  model: Schema.Struct({
    cheering: Schema.Boolean,
    cheers: Schema.Int,
    held: Schema.Boolean,
  }),
  message: Message,
  events: CalorieRingEvents,
  reads: { app: Ambient },
}).make({
  init: ($) => {
    const first = $.set({ cheering: false, cheers: 0, held: false });

    return ringIn($.props).isRaised ? first.run(celebrate($.props)) : first;
  },
  onPropsChange: (props, before) =>
    ringIn(props).isRaised && !ringIn(before).isRaised
      ? Message.Raised()
      : undefined,
  update: {
    Answered: ($, { level }) => $.emit(CalorieRingEvents.Hunger({ level })),
    Celebrated: ($, { celebrates }) =>
      celebrates
        ? $.evolve({ cheering: true, cheers: (count) => count + 1 }).run(
            Cheer.make({})
          )
        : $.model,
    Cheered: ($) => $.evolve({ cheering: false }),
    Held: ($) => $.evolve({ held: true }).run(FeelHold.make()),
    Lifted: ($) => $.evolve({ held: false }),
    PressedActivity: ($) =>
      $.run(AppRoute.Activity.push().pipe(Command.asNoop)),
    PressedMacro: ($, { key }) =>
      $.run(AppRoute.Macro.push({ params: { key } }).pipe(Command.asNoop)),
    PressedMeals: ($) => $.emit(CalorieRingEvents.Meals()),
    Raised: ($) => $.run(celebrate($.props)),
  },
  view: (h, { cheering, cheers, held }) => {
    const { language, scheme } = h.reads.app;
    const { radius, space } = theme(scheme);
    const { summary } = h.props;
    const said = { language, ring: ringIn(h.props), summary };

    return h.view
      .style({
        // Opaque under the gradient, so that the shadow has the card's shape.
        backgroundColor: COLOR.cardDeep,
        backgroundImage: CARD,
        borderRadius: radius.card,
        marginHorizontal: space.screen,
        padding: space.lg,
        // The last row is a target of 44 points with room of its own below.
        paddingBottom: space.xs,
        shadowColor: COLOR.shadow,
        shadowOffset: { height: 10, width: 0 },
        shadowOpacity: 0.25,
        shadowRadius: 14,
      })
      .children(
        h.view
          .style({ alignItems: "center", flexDirection: "row", gap: 18 })
          .children(
            RingDial(h, {
              cheering,
              cheers,
              onHold: Message.Held(),
              onLift: Message.Lifted(),
              onPress: Message.PressedActivity(),
              said,
            }),
            RingTerms(h, {
              onActivity: Message.PressedActivity(),
              onMeals: Message.PressedMeals(),
              said,
            }),
            held && Peek(h, said)
          ),
        Block(h)
          .style({ marginTop: space.lg, paddingTop: space.md })
          .children(
            MacroGauges(h, {
              onMacro: (key) => Message.PressedMacro({ key }),
              summary,
            })
          ),
        summary.alcoholG > 0 && Alcohol(h, summary),
        summary.asksHunger && Hunger(h),
        Door(h, said)
      );
  },
});
