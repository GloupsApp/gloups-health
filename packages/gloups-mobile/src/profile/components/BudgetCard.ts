import * as Native from "@effect/ui-native/Native";
import { Goal } from "@gloups/domain/rules/nutrition";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatCalories, formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { AnimatedNumber } from "#kit/AnimatedNumber";
import { beside } from "#kit/beside";
import { Group } from "#kit/Group";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  Moved: { byKcal: Schema.Finite },
  Faded: {},
});

const Fade = Command.make("BudgetCard.fade", { mode: "switch" }, () =>
  Effect.as(Effect.sleep("1600 millis"), Message.Faded())
);

/**
 * The figure every choice moves, what it is made of, and for a moment how far
 * it moved.
 */
export const BudgetCard = Native.component({
  name: "BudgetCard",
  props: Schema.Struct({
    kcal: Schema.Finite,
    /** What the body spends on an ordinary day, 0 while it is not known. */
    maintenanceKcal: Schema.Finite,
    adjustKcal: Schema.Finite,
    goal: Goal,
    /** The choices could not be saved as they are. */
    dim: Schema.Boolean,
  }),
  model: Schema.Struct({ movedKcal: Schema.Finite }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ movedKcal: 0 }),
  onPropsChange: ({ kcal }, before) =>
    kcal === before.kcal
      ? undefined
      : Message.Moved({ byKcal: kcal - before.kcal }),
  update: {
    Faded: ($) => $.evolve({ movedKcal: 0 }),
    Moved: ($, { byKcal }) => $.evolve({ movedKcal: byKcal }).run(Fade.make()),
  },
  view: (h, { movedKcal }) => {
    const { language, largeText, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { fill, row } = beside(h);
    const { adjustKcal, dim, goal, kcal, maintenanceKcal } = h.props;
    // The bar is the larger of the two figures; its lighter part is what the
    // goal takes, or adds.
    const share =
      maintenanceKcal > 0
        ? Math.min(kcal, maintenanceKcal) / Math.max(kcal, maintenanceKcal)
        : 1;
    const gap = formatKcal(Math.abs(maintenanceKcal - kcal), language);

    return Group(h)
      .style({
        gap: 6,
        opacity: dim ? 0.5 : 1,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
      })
      .children(
        h.view
          .style({ alignItems: "baseline", gap: space.sm, ...row })
          .children(
            Text(h, "caption", "inkSecondary")
              .style(fill)
              .children(t(language, "account.dailyGoal")),
            // It keeps its room while empty, so the figure beside it stays put.
            (movedKcal !== 0 || !largeText) &&
              Text(h, "meta", "inkSecondary")
                .prop("numberOfLines", 1)
                .style(largeText ? {} : { textAlign: "right", width: 76 })
                .children(
                  movedKcal === 0
                    ? ""
                    : `${movedKcal > 0 ? "+" : ""}${formatCalories(movedKcal, language)}`
                ),
            AnimatedNumber(h, {
              props: { value: kcal },
              view: ({ shown }) =>
                Text(h, "figure")
                  .prop("accessibilityLabel", formatCalories(kcal, language))
                  .children(formatCalories(shown, language)),
            })
          ),
        maintenanceKcal > 0 &&
          h.view
            .style({
              backgroundColor:
                goal === "gain" ? `${color.accent}59` : color.track,
              borderRadius: 4,
              flexDirection: "row",
              height: 8,
              overflow: "hidden",
            })
            .children(
              h.view.style({
                backgroundColor: color.accent,
                width: `${share * 100}%`,
              })
            ),
        h.view
          .style({ gap: space.sm, justifyContent: "space-between", ...row })
          .children(
            Text(h, "caption", "inkSecondary")
              .prop("numberOfLines", largeText ? undefined : 1)
              .style({ flexShrink: 1 })
              .children(
                goal === "maintain"
                  ? t(language, "account.profile.budget.maintain")
                  : t(language, "account.profile.budget.burn", {
                      kcal: formatKcal(maintenanceKcal, language),
                    })
              ),
            goal !== "maintain" &&
              Text(h, "caption", "inkSecondary")
                .prop("numberOfLines", largeText ? undefined : 1)
                .children(
                  t(
                    language,
                    goal === "lose"
                      ? "account.profile.budget.less"
                      : "account.profile.budget.more",
                    { kcal: gap }
                  ),
                  adjustKcal !== 0 &&
                    t(language, "account.profile.budget.adjusted")
                )
          )
      );
  },
});
