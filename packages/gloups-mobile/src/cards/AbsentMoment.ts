import * as Native from "@effect/ui-native/Native";
import { IsoDate } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { MealType } from "@gloups/domain/rules/meal";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatMealType } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { AppRoute } from "../routes.ts";

/** When a meal still missing reads as skipped rather than not yet eaten. */
export const DUE_HOUR = {
  breakfast: 11,
  dinner: 22,
  lunch: 15,
} as const satisfies Partial<Record<MealType, number>>;

const Props = Schema.Struct({
  moment: MealType,
  /** The person said they went without it. */
  fasted: Schema.Boolean,
  /** The past day it is missing from, which "Log" adds to. Without it, today. */
  date: Schema.optional(IsoDate),
});

/** The words that name the moment. "Collation" is feminine: "Collation sautée". */
const sayer =
  (moment: MealType, language: Language) =>
  (key: "logLabel" | "notLogged" | "skipped") => {
    const name = formatMealType(moment, language);

    return t(
      language,
      moment === "snack"
        ? `logging.absentMoment.${key}_snack`
        : `logging.absentMoment.${key}`,
      { moment: key === "skipped" ? name : Str.toLowerCase(name) }
    );
  };

const Message = UiSchema.TaggedEnum({
  PressedLog: {},
  Said: { fasted: Schema.Boolean },
});

export const AbsentMomentEvents = UiSchema.TaggedEnum({
  /** They went without it, or take that back. */
  Said: { fasted: Schema.Boolean },
});

/**
 * A meal that did not happen, as a row in its own place in the journal: one
 * press logs it after all, another says it was skipped, so the day reads as
 * whole rather than half written, and one more takes that back. A past day
 * only offers to log it.
 */
export const AbsentMoment = Native.component({
  name: "AbsentMoment",
  props: Props,
  model: Schema.Null,
  message: Message,
  events: AbsentMomentEvents,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    // The moment is read from what the photo shows, not passed along.
    PressedLog: ($) =>
      $.run(
        AppRoute.Camera.push({ search: { date: $.props.date } }).pipe(
          Command.asNoop
        )
      ),
    Said: ($, { fasted }) => $.emit(AbsentMomentEvents.Said({ fasted })),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { date, fasted, moment } = h.props;
    const today = date === undefined;
    const say = sayer(moment, language);
    const missing = today
      ? say("notLogged")
      : t(language, "logging.absentMoment.nothingLogged");
    const label = fasted ? say("skipped") : missing;

    const says = t(
      language,
      fasted ? "logging.absentMoment.undo" : "logging.absentMoment.didNotEat"
    );

    const badge = h.view
      .style({
        alignItems: "center",
        backgroundColor: fasted ? color.surface : color.accent,
        borderRadius: 15,
        height: 30,
        justifyContent: "center",
        marginHorizontal: 7,
        width: 30,
      })
      .children(
        Icon({
          color: fasted ? color.inkSecondary : color.onPrimary,
          name: fasted ? "minus" : "plus",
          size: 15,
          weight: "bold",
        })
      );

    const end = {
      justifyContent: "center",
      minHeight: 44,
      paddingHorizontal: space.md,
    } as const;

    return h.view
      .style({
        alignItems: "center",
        backgroundColor: color.card,
        flexDirection: "row",
        gap: 12,
        minHeight: 64,
        paddingLeft: space.lg,
        paddingRight: space.xs,
      })
      .children(
        badge,
        h.view.style({ alignItems: "flex-start", flex: 1 }).children(
          Text(h, "body").children(label),
          // The quieter answer: under the label, where "Log" stays the obvious one.
          today &&
            !fasted &&
            Tap(h, {
              hitSlop: { bottom: 12, right: 12, top: 6 },
              id: "skip",
              onPress: Message.Said({ fasted: true }),
            })
              .prop("accessibilityLabel", says)
              .children(Text(h, "meta", "accentText").children(says))
        ),
        today &&
          fasted &&
          Tap(h, { id: "undo", onPress: Message.Said({ fasted: false }) })
            .prop("accessibilityLabel", `${says}, ${Str.toLowerCase(label)}`)
            .style(end)
            .children(Text(h, "label", "accentText").children(says)),
        !fasted &&
          Tap(h, { id: "log", onPress: Message.PressedLog() })
            .prop("accessibilityLabel", say("logLabel"))
            .style(end)
            .children(
              Text(h, "label", "accentText").children(
                t(language, "logging.absentMoment.log")
              )
            )
      );
  },
});
