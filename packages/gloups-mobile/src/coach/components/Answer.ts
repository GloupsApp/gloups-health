import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Animation from "@effect/ui-native/kit/Animation";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import type { CoachTool } from "@gloups/domain/Ai/CoachVoice";
import { TurnId } from "@gloups/domain/Coach/Turn.id";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { PlateSkeleton } from "./PlateSkeleton.ts";
import { BUBBLE_RADIUS, Said } from "./Said.ts";

const Message = UiSchema.TaggedEnum({ Appeared: {} });

// `init` cannot read the language, and the announcement needs it.
const Appear = Command.make("Answer.appear", {}, () =>
  Effect.succeed(Message.Appeared())
);

/** What the coach is at, in the words of the step. */
const STEPS = {
  fix_meal: "fixMeal",
  log_meal: "logMeal",
  read_days: "readDays",
  read_weights: "readWeights",
  remove_meal: "removeMeal",
  set_lever: "setLever",
  show_plate: "showPlate",
} as const satisfies Record<CoachTool, string>;

/** The wait, said truthfully: the coach at work, and the step it is on. */
const Thinking = <Msg>(h: Look<Msg>, tool: CoachTool | null) => {
  const { language, reduceMotion, scheme } = h.reads.app;
  const { color, font } = theme(scheme);
  const label = t(
    language,
    `planning.coach.steps.${tool === null ? "thinking" : STEPS[tool]}`
  );

  return h.view
    .key("thinking")
    .props({
      accessibilityLabel: label,
      accessibilityLiveRegion: "polite",
      accessible: true,
    })
    .style({
      alignItems: "center",
      alignSelf: "flex-start",
      backgroundColor: color.card,
      borderRadius: BUBBLE_RADIUS,
      flexDirection: "row",
      gap: 10,
      paddingLeft: 8,
      paddingRight: 14,
      paddingVertical: 8,
    })
    .children(
      GloupMark(h, { props: { enter: false, size: 26 } }),
      // Keyed on the words, so each step fades in rather than snaps.
      h.view
        .key(label)
        .style({ flexShrink: 1 })
        .pipe(
          Animation.style(
            { opacity: 1 },
            reduceMotion
              ? Animation.immediate
              : Animation.timing({ duration: 260 }),
            { opacity: 0 }
          )
        )
        .children(
          Text(h, "label", "inkSecondary").style(font.body).children(label)
        )
    );
};

/**
 * The answer while it is written. It alone follows the words, so a few more
 * draw this again and not the conversation.
 */
export const Answer = Native.component({
  name: "Answer",
  props: Schema.Struct({
    /** Null while the question is on its way. */
    turn: Schema.NullOr(TurnId),
  }),
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
  queries: {
    sheet: {
      query: GloupsUI.CoachTurnSheet,
      args: ({ props }) =>
        props.turn === null ? undefined : { key: props.turn },
      dropPrevious: true,
    },
  },
}).make({
  init: ($) => $.set(null).run(Appear.make({})),
  update: {
    // VoiceOver has no live regions: the wait is said once, as it starts.
    Appeared: ($) =>
      $.reads.app.os === "ios"
        ? $.run(
            AccessibilityInfo.Announce.make({
              announcement: t(
                $.reads.app.language,
                "planning.coach.steps.thinking"
              ),
            }).pipe(Command.asNoop)
          )
        : $.model,
  },
  view: (h) => {
    const sheet = AsyncResult.value(h.queries.sheet).pipe(
      Option.flatMap(({ state }) => state),
      Option.getOrNull
    );
    const { text = "", tool = null } = sheet ?? {};

    return h.view
      .style({ gap: 8 })
      .children(
        text === ""
          ? Thinking(h, tool)
          : Said(h, { text })
              .key("words")
              .style({ alignSelf: "flex-start", maxWidth: "84%" }),
        tool === "show_plate" && PlateSkeleton(h, {})
      );
  },
});
