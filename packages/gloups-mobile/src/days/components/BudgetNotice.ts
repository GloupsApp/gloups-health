import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { Verdict } from "@gloups/domain/rules/body";
import type { Language } from "@gloups/domain/rules/language";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatCalories } from "#format/format";
import { formatKg } from "#format/progress-format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { Icon, type IconName } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import { SignedIn } from "#session/components/SignedIn";

import { AppRoute } from "../../routes.ts";

const Message = UiSchema.TaggedEnum({
  PressedGotIt: {},
  PressedUndo: {},
  PressedSlow: {},
  PressedWhy: {},
  Told: {},
  NotTold: {},
});

/** What was measured, against the pace that was asked for. */
const adjusted = (verdict: Verdict, language: Language): string => {
  // As the profile offers the one, and as Progress shows the other.
  const asked = formatDecimal(Math.abs(verdict.askedKgPerWeek), language);
  const kg = formatKg(Math.abs(verdict.observedKgPerWeek), language);

  if (verdict.askedKgPerWeek === 0) {
    return t(language, "home.budget.adjustedMaintain", { kg });
  }

  return verdict.observedKgPerWeek < 0
    ? t(language, "home.budget.adjustedLosing", { asked, kg })
    : t(language, "home.budget.adjustedGaining", { asked, kg });
};

const said = (verdict: Verdict, language: Language) => {
  const kcal = formatCalories(verdict.budgetKcal, language);
  const hungry = verdict.hungryDays;

  switch (verdict.verdict) {
    case "adjusted":
      return {
        body: adjusted(verdict, language),
        title: t(language, "home.budget.adjustedTitle", { kcal }),
      };
    case "under_floor":
      return {
        body: t(language, "home.budget.underFloorBody", {
          kg: formatKg(Math.abs(verdict.observedKgPerWeek), language),
        }),
        title: t(language, "home.budget.underFloorTitle", { kcal }),
      };
    default:
      return {
        body: t(
          language,
          verdict.verdict === "held"
            ? "home.budget.heldBody"
            : "home.budget.strainedBody",
          { hungry }
        ),
        title: t(language, "home.budget.unchangedTitle", { kcal }),
      };
  }
};

const iconOf = ({ deltaKcal, verdict }: Verdict): IconName => {
  if (verdict !== "adjusted") {
    return "exclamation";
  }

  return deltaKcal < 0 ? "minus" : "plus";
};

const Choice = <Msg>(
  h: Look<Msg>,
  {
    hint,
    id,
    label,
    onPress,
    tone,
  }: {
    readonly id: string;
    readonly label: string;
    readonly hint?: string;
    readonly tone?: Tone;
    readonly onPress: Msg;
  }
) => {
  const { color, radius, space } = theme(h.reads.app.scheme);

  return Tap(h, { id, onPress })
    .props({ accessibilityHint: hint, accessibilityLabel: label })
    .style({
      alignItems: "center",
      backgroundColor: color.surface,
      borderRadius: radius.pill,
      flex: 1,
      justifyContent: "center",
      minHeight: 44,
      paddingHorizontal: space.sm,
    })
    .children(
      Text(h, "meta", tone)
        .props({ adjustsFontSizeToFit: true, numberOfLines: 1 })
        .children(label)
    );
};

/**
 * What a fortnight review did, said once. The goal moves by itself because a
 * figure nobody validates stays wrong, but it never moves quietly: this says
 * what changed and why, and puts the calories back in one press. Key it by its
 * review. Both answers need a network: the notice is back without one.
 */
export const BudgetNotice = Native.component({
  name: "BudgetNotice",
  props: Schema.Struct({ verdict: Verdict }),
  model: Schema.Struct({ closed: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({ closed: false }),
  update: {
    NotTold: ($) =>
      $.evolve({ closed: false }).send(
        Toasts,
        ToastsMessage.Shown({
          toast: {
            message: t($.reads.app.language, "home.today.trouble.server"),
          },
        })
      ),
    PressedGotIt: ($) =>
      $.evolve({ closed: true }).run(
        GloupsUI.AcknowledgeReview.make({
          input: { person: $.reads.person },
        }).pipe(
          Command.match({
            onFailure: () => Message.NotTold(),
            onSuccess: () => Message.Told(),
          })
        )
      ),
    PressedSlow: ($) => $.run(AppRoute.Profile.push().pipe(Command.asNoop)),
    PressedUndo: ($) =>
      $.evolve({ closed: true }).run(
        GloupsUI.UndoReview.make({ input: { person: $.reads.person } }).pipe(
          Command.match({
            onFailure: () => Message.NotTold(),
            onSuccess: () => Message.Told(),
          })
        )
      ),
    PressedWhy: ($) => $.run(AppRoute.Activity.push().pipe(Command.asNoop)),
    // The body's own sheet takes it away.
    Told: ($) => $.model,
  },
  view: (h, { closed }) => {
    const { language, scheme } = h.reads.app;
    const { color, radius, space } = theme(scheme);
    const { verdict } = h.props;
    const { body, title } = said(verdict, language);
    const isAdjusted = verdict.verdict === "adjusted";

    return closed
      ? h.view
      : h.view
          .style({
            backgroundColor: color.card,
            borderRadius: radius.card,
            marginHorizontal: space.screen,
            marginTop: space.lg,
            padding: space.lg,
          })
          .children(
            h.view
              .style({
                alignItems: "flex-start",
                flexDirection: "row",
                gap: space.md,
              })
              .children(
                h.view
                  .style({
                    alignItems: "center",
                    backgroundColor: isAdjusted
                      ? color.positiveSoft
                      : color.surface,
                    borderRadius: 16,
                    height: 32,
                    justifyContent: "center",
                    width: 32,
                  })
                  .children(
                    Icon({
                      color: isAdjusted ? color.positiveText : color.accentText,
                      name: iconOf(verdict),
                      size: 15,
                      weight: "bold",
                    })
                  ),
                h.view
                  .style({ flex: 1, gap: 3 })
                  .children(
                    Text(h, "label").children(title),
                    Text(h, "caption", "inkSecondary").children(body)
                  )
              ),
            h.view
              .style({
                flexDirection: "row",
                gap: space.sm,
                marginTop: space.md,
              })
              .children(
                Choice(h, {
                  id: "got it",
                  label: t(language, "home.budget.gotIt"),
                  onPress: Message.PressedGotIt(),
                }),
                isAdjusted &&
                  Choice(h, {
                    hint: t(language, "home.budget.undoHint"),
                    id: "undo",
                    label: t(language, "home.budget.keepOld"),
                    onPress: Message.PressedUndo(),
                  }),
                // Nothing to undo: what this fortnight asks for is a gentler pace.
                (verdict.verdict === "held" ||
                  verdict.verdict === "strained") &&
                  Choice(h, {
                    hint: t(language, "home.budget.slowHint"),
                    id: "slow",
                    label: t(language, "home.budget.slow"),
                    onPress: Message.PressedSlow(),
                  }),
                Choice(h, {
                  hint: t(language, "home.budget.whyHint"),
                  id: "why",
                  label: t(language, "home.budget.why"),
                  onPress: Message.PressedWhy(),
                  tone: "accentText",
                })
              )
          );
  },
});
