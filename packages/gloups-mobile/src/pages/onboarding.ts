import * as BackHandler from "@effect/ui-native/kit/BackHandler";
import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import {
  ADULT_AGE,
  Goal,
  lowestHealthyKg,
  MAX_GAIN_SHARE,
} from "@gloups/domain/rules/nutrition";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Num from "effect/Number";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { SourcesLink } from "#cards/SourcesLink";
import { formatKcal } from "#format/format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { AboveKeyboard } from "#kit/AboveKeyboard";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon, type IconName } from "#kit/Icon";
import { NumberField } from "#kit/NumberField";
import { Segmented } from "#kit/Segmented";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";
import { ConnectBody, KnownBody, ReadBody } from "#profile/commands";
import { MeasureRow } from "#profile/components/MeasureRow";
import {
  budgetOf,
  Change,
  changed,
  gentlePace,
  GOAL_RATES,
  isHeight,
  isTooFast,
  isWeight,
  limitsOf,
  OLDEST_YEAR,
  ProfileDraft,
  RATES,
  startingPace,
  suggestedTarget,
  youngestYear,
} from "#profile/draft";
import { HoldProfile, SaveProfile } from "#profile/save";
import { StartFrom } from "#session/commands";
import { PhoneTime, ReadTime } from "#sync/clock";
import { ReadHealth } from "#sync/HealthSync";

import { AppRoute } from "../routes.ts";
import { Opening } from "./Opening.ts";

const STEPS = 3;

const Message = UiSchema.TaggedEnum({
  Started: { moment: PhoneTime },
  Changed: { change: Change },
  /** What Health answered: a body, or that it can be connected. */
  ReadBody: { body: Schema.NullOr(KnownBody), offered: Schema.Boolean },
  PressedConnect: {},
  PressedBack: {},
  PressedNext: {},
  /** The server has it, as this version. */
  Taken: { version: Schema.Int },
  /** This phone holds it too, or is no longer waited for. */
  Held: {},
  NotSaved: {},
  /** They have had time to read their goal. */
  Ended: {},
});
type Message = typeof Message.Type;

/** Lets the figure be read before leaving: it answers the three questions. */
const LetRead = Command.make("OnboardingPage.letRead", {}, () =>
  Effect.as(Effect.sleep("900 millis"), Message.Ended())
);

const GOALS: readonly { readonly goal: Goal; readonly icon: IconName }[] = [
  { goal: "lose", icon: "trendDown" },
  { goal: "maintain", icon: "equal" },
  { goal: "gain", icon: "trendUp" },
];

/** Until someone says otherwise. */
const start = (now: number): ProfileDraft => ({
  // Until Health has a week of a watch: a quiet guess costs nobody a meal.
  activityLevel: "light",
  birthYear: youngestYear(now) + ADULT_AGE - 30,
  expecting: false,
  goal: "lose",
  heightCm: 175,
  rateKgPerWeek: GOAL_RATES.lose,
  sex: "male",
  skippedMoments: [],
  targetWeightKg: 70,
  weightKg: 75,
});

/** What Health already knows is not asked twice. */
const filled = (draft: ProfileDraft, known: KnownBody): ProfileDraft => ({
  ...draft,
  birthYear: known.birthYear ?? draft.birthYear,
  heightCm: Math.round(known.heightCm ?? draft.heightCm),
  sex: known.sex ?? draft.sex,
  weightKg: known.weightKg ?? draft.weightKg,
});

/** What they chose by themselves for this goal, and no longer follows. */
interface Picks {
  readonly picksPace: boolean;
  readonly picksTarget: boolean;
}

/**
 * What they say, as it is asked. The target and the pace follow their body
 * until they pick one, and start again with each goal.
 */
const asking = (
  said: ProfileDraft,
  { now, picksPace, picksTarget }: Picks & { readonly now: number }
) => {
  const draft = picksTarget
    ? said
    : { ...said, targetWeightKg: suggestedTarget(said) };

  return {
    draft: picksPace
      ? draft
      : { ...draft, rateKgPerWeek: startingPace({ draft, now }) },
    picksPace,
    picksTarget,
  };
};

const isGoal = Predicate.isTagged("Goal");

const picksTarget = (change: Change): boolean =>
  Predicate.isTagged(change, "Nudged") ||
  (Predicate.isTagged(change, "Figure") && change.field === "targetWeightKg");

/** What they still choose by themselves, once that is said. */
const picksAfter = (change: Change, before: Picks): Picks => ({
  picksPace:
    Predicate.isTagged(change, "Rate") || (before.picksPace && !isGoal(change)),
  picksTarget: picksTarget(change) || (before.picksTarget && !isGoal(change)),
});

type Measure = "birthYear" | "heightCm" | "targetWeightKg" | "weightKg";
type Hints = Readonly<Record<Measure, string | null>>;

/** What is wrong with each figure, in words: a greyed button says nothing. */
const hintsOf = (
  draft: ProfileDraft,
  { language, now }: { readonly language: Language; readonly now: number }
): Hints => {
  const weight = t(language, "account.onboarding.hints.weight");
  const year = () => {
    if (draft.birthYear < OLDEST_YEAR) {
      return t(language, "account.onboarding.hints.year");
    }

    return draft.birthYear > youngestYear(now)
      ? t(language, "account.onboarding.hints.adultsOnly", { age: ADULT_AGE })
      : null;
  };

  const target = () => {
    const { goal, targetWeightKg, weightKg } = draft;

    if (targetWeightKg === null || !isWeight(weightKg)) {
      return null;
    }

    if (!isWeight(targetWeightKg)) {
      return weight;
    }

    // Under a healthy weight there is nothing to lose, which is said below.
    if (goal === "lose" && lowestHealthyKg(draft.heightCm) >= weightKg) {
      return null;
    }

    const isBehind =
      goal === "lose" ? targetWeightKg >= weightKg : targetWeightKg <= weightKg;

    return isBehind
      ? t(
          language,
          goal === "lose"
            ? "account.onboarding.hints.aimLower"
            : "account.onboarding.hints.aimHigher",
          { kg: formatDecimal(weightKg, language) }
        )
      : null;
  };

  return {
    birthYear: year(),
    heightCm: isHeight(draft.heightCm)
      ? null
      : t(language, "account.onboarding.hints.height"),
    targetWeightKg: target(),
    weightKg: isWeight(draft.weightKg) ? null : weight,
  };
};

/** Whether the step can be left: each asks for its own figures. */
const isReady = ({
  draft,
  hints,
  now,
  step,
}: {
  readonly draft: ProfileDraft;
  readonly hints: Hints;
  readonly now: number;
  readonly step: number;
}): boolean => {
  if (step === 0) {
    return hints.birthYear === null;
  }

  if (step === 1) {
    return hints.heightCm === null && hints.weightKg === null;
  }

  const limits = limitsOf({ draft, now });

  return !(
    Arr.some(Rec.values(hints), Predicate.isNotNull) ||
    limits.isExpectingLoss ||
    limits.isUnderFloor ||
    limits.aimsUnderFloor
  );
};

const Question = <R>(
  h: Look<Message>,
  {
    children,
    hint,
    title,
  }: {
    readonly title: string;
    readonly hint: string;
    readonly children: readonly Native.NoTextInput<Message, R>[];
  }
) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view
    .style({ gap: space.xl })
    .children(
      h.view
        .style({ gap: space.xs, paddingHorizontal: space.xs })
        .children(
          Heading(h, "title").children(title),
          Text(h, "body", "inkSecondary").children(hint)
        ),
      ...children
    );
};

/** What is wrong, under the group that holds it. */
const Hint = (h: Look<Message>, hint: string | null) =>
  hint !== null &&
  Text(h, "caption", "danger")
    .key(hint)
    .prop("accessibilityLiveRegion", "polite")
    .style({ paddingHorizontal: theme(h.reads.app.scheme).space.lg })
    .children(hint);

const Warning = (h: Look<Message>, words: string) =>
  Text(h, "caption", "accentText")
    .style({ paddingHorizontal: theme(h.reads.app.scheme).space.lg })
    .children(words);

interface Step {
  readonly draft: ProfileDraft;
  readonly hints: Hints;
}

const say = (change: Change) => Message.Changed({ change });

const figure = (field: Measure) => (value: number) =>
  say(Change.Figure({ field, value }));

const WhoStep = (h: Look<Message>, { draft, hints }: Step) => {
  const { language } = h.reads.app;
  const label = t(language, "account.onboarding.who.birthYear");

  return Question(h, {
    children: [
      Segmented(h, {
        id: "sex",
        onPick: (sex) => say(Change.Sex({ sex })),
        options: [
          { label: t(language, "account.sex.male"), value: "male" },
          { label: t(language, "account.sex.female"), value: "female" },
        ],
        value: draft.sex,
      }),
      draft.sex === "female" &&
        Segmented(h, {
          id: "expecting",
          onPick: (answer) =>
            say(Change.Expecting({ isExpecting: answer === "yes" })),
          options: [
            {
              label: t(language, "account.onboarding.who.notExpecting"),
              value: "no",
            },
            {
              label: t(language, "account.onboarding.who.expecting"),
              value: "yes",
            },
          ],
          value: draft.expecting ? "yes" : "no",
        }),
      h.view.style({ gap: 6 }).children(
        Group(h).children(
          MeasureRow(h, {
            first: true,
            id: "birthYear",
            label,
            minFieldWidth: 44,
            minHeight: 52,
            onChange: figure("birthYear"),
            spoken: label,
            value: draft.birthYear,
            wrong: hints.birthYear !== null,
          })
        ),
        Hint(h, hints.birthYear)
      ),
    ],
    hint: t(language, "account.onboarding.who.hint"),
    title: t(language, "account.onboarding.who.title"),
  });
};

const BodyStep = (h: Look<Message>, { draft, hints }: Step) => {
  const { language } = h.reads.app;
  const height = t(language, "account.measure.height");
  const weight = t(language, "account.measure.weight");

  return Question(h, {
    children: [
      h.view.style({ gap: 6 }).children(
        Group(h).children(
          MeasureRow(h, {
            first: true,
            id: "heightCm",
            label: height,
            minFieldWidth: 44,
            minHeight: 52,
            onChange: figure("heightCm"),
            spoken: t(language, "account.onboarding.inCentimeters", {
              label: height,
            }),
            unit: "cm",
            value: draft.heightCm,
            wrong: hints.heightCm !== null,
          }),
          MeasureRow(h, {
            id: "weightKg",
            label: weight,
            minFieldWidth: 44,
            minHeight: 52,
            onChange: figure("weightKg"),
            spoken: t(language, "account.onboarding.inKilos", {
              label: weight,
            }),
            unit: "kg",
            value: draft.weightKg,
            wrong: hints.weightKg !== null,
          })
        ),
        Hint(h, hints.heightCm),
        Hint(h, hints.weightKg)
      ),
    ],
    hint: t(language, "account.onboarding.body.hint"),
    title: t(language, "account.onboarding.body.title"),
  });
};

/** Health, offered once: what it fills in, and the button that asks for it. */
const HealthCard = (h: Look<Message>, isAsking: boolean) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Group(h)
    .style({ gap: space.md, padding: space.lg })
    .children(
      h.view.style({ flexDirection: "row", gap: space.md }).children(
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.surface,
            borderRadius: 8,
            height: 30,
            justifyContent: "center",
            width: 30,
          })
          .children(
            Icon({ color: color.danger, name: "heart", size: 17, solid: true })
          ),
        h.view.style({ flex: 1, gap: 2 }).children(
          Text(h, "bodyStrong").children(
            t(language, "account.onboarding.healthCard.title", {
              store: t(language, "account.healthStore.ios"),
            })
          ),
          Text(h, "caption", "inkSecondary").children(
            t(language, "account.onboarding.healthCard.body")
          )
        )
      ),
      // Alone: Apple wants no way out beside a button its question comes after.
      Button(h, {
        id: "connect",
        label: t(language, "account.onboarding.healthCard.connect"),
        loading: isAsking,
        onPress: Message.PressedConnect(),
        size: "compact",
      }).style({ alignSelf: "flex-start" })
    );
};

const Goals = (
  h: Look<Message>,
  {
    draft: { expecting, goal: picked },
    safeRateKgPerWeek,
  }: { readonly draft: ProfileDraft; readonly safeRateKgPerWeek: number }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Group(h)
    .prop("role", "radiogroup")
    .children(
      // Not offered to someone expecting: no deficit is planned for them.
      Arr.map(expecting ? Arr.drop(GOALS, 1) : GOALS, (option, index) => {
        const isPicked = option.goal === picked;

        return Tap(h, {
          id: option.goal,
          onPress: say(
            Change.Goal({
              goal: option.goal,
              keepsTarget: false,
              safeRateKgPerWeek,
            })
          ),
          state: { checked: isPicked, selected: isPicked },
        })
          .key(option.goal)
          .prop("role", "radio")
          .style({
            alignItems: "center",
            flexDirection: "row",
            paddingLeft: space.lg,
          })
          .children(
            h.view
              .style({
                alignItems: "center",
                backgroundColor: color.accent,
                borderRadius: 7,
                height: 30,
                justifyContent: "center",
                width: 30,
              })
              .children(
                Icon({
                  color: color.onPrimary,
                  name: option.icon,
                  size: 17,
                  weight: "semibold",
                })
              ),
            h.view
              .style({
                alignItems: "center",
                borderTopColor: color.line,
                borderTopWidth: index === 0 ? 0 : hairline,
                flex: 1,
                flexDirection: "row",
                gap: space.md,
                marginLeft: space.md,
                minHeight: 60,
                paddingRight: space.lg,
                paddingVertical: 10,
              })
              .children(
                h.view
                  .style({ flex: 1, gap: 1 })
                  .children(
                    Text(h, "bodyStrong").children(
                      t(
                        language,
                        `account.onboarding.goals.${option.goal}.label`
                      )
                    ),
                    Text(h, "caption", "inkSecondary").children(
                      t(
                        language,
                        `account.onboarding.goals.${option.goal}.detail`
                      )
                    )
                  ),
                isPicked &&
                  Icon({
                    color: color.accent,
                    name: "check",
                    size: 18,
                    weight: "bold",
                  })
              )
          );
      })
    );
};

/** The weight they aim at, typed, or a kilo at a time. */
const Target = (
  h: Look<Message>,
  { hint, value }: { readonly value: number; readonly hint: string | null }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space, text } = theme(scheme);

  return h.view.style({ gap: 6 }).children(
    Eyebrow(h)
      .style({ paddingHorizontal: space.lg })
      .children(t(language, "account.targetWeight")),
    Group(h)
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.xs,
        minHeight: 52,
        paddingLeft: space.lg,
        paddingRight: space.sm,
      })
      .children(
        NumberField(h, {
          key: "target",
          onEmit: { Changed: ({ value: kg }) => figure("targetWeightKg")(kg) },
          props: { value },
          view: ({ input }) =>
            input(
              h.input
                .prop(
                  "accessibilityLabel",
                  t(language, "account.onboarding.goal.targetWeightKilos")
                )
                .style({
                  ...text.body,
                  color: hint === null ? color.ink : color.danger,
                  minHeight: 44,
                  padding: 0,
                })
            ),
        }),
        Text(h, "body", "inkSecondary").style({ flex: 1 }).children("kg"),
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.surface,
            borderRadius: radius.pill,
            flexDirection: "row",
          })
          .children(
            Arr.map([-1, 1], (byKg) =>
              Tap(h, {
                hitSlop: 4,
                id: `nudge:${byKg}`,
                onPress: say(Change.Nudged({ byKg })),
              })
                .key(String(byKg))
                .prop(
                  "accessibilityLabel",
                  t(
                    language,
                    byKg < 0
                      ? "account.onboarding.goal.kiloLess"
                      : "account.onboarding.goal.kiloMore"
                  )
                )
                .style({
                  alignItems: "center",
                  borderLeftColor: color.line,
                  borderLeftWidth: byKg > 0 ? hairline : 0,
                  height: 36,
                  justifyContent: "center",
                  width: 48,
                })
                .children(
                  Icon({
                    color: color.ink,
                    name: byKg < 0 ? "minus" : "plus",
                    size: 17,
                    weight: "bold",
                  })
                )
            )
          )
      ),
    Hint(h, hint)
  );
};

const GoalStep = (
  h: Look<Message>,
  { draft, hints, now }: Step & { readonly now: number }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const budget = budgetOf({ adjustKcal: 0, draft, now, usualMovingKcal: null });
  // The step before let no figure through that gives no day.
  const { maintenanceKcal = 0, safeRateKgPerWeek = GOAL_RATES.lose } =
    budget ?? {};
  const { aimsUnderFloor, floor, isUnderFloor } = limitsOf({ draft, now });

  return Question(h, {
    children: [
      Goals(h, { draft, safeRateKgPerWeek }),
      draft.expecting &&
        Warning(h, t(language, "account.onboarding.goal.expecting")),
      draft.targetWeightKg !== null &&
        Target(h, { hint: hints.targetWeightKg, value: draft.targetWeightKg }),
      draft.targetWeightKg !== null &&
        h.view.style({ gap: 6 }).children(
          Eyebrow(h)
            .style({ paddingHorizontal: space.lg })
            .children(t(language, "account.onboarding.goal.pace")),
          Segmented(h, {
            id: "rate",
            onPick: (rate) => say(Change.Rate({ rateKgPerWeek: Number(rate) })),
            options: Arr.map(RATES, (rate) => ({
              label: t(language, "account.onboarding.goal.rate", {
                rate: formatDecimal(rate, language),
              }),
              value: String(rate),
            })),
            value: String(draft.rateKgPerWeek),
          }),
          isTooFast({ draft, maintenanceKcal }) &&
            Warning(
              h,
              t(
                language,
                draft.goal === "gain"
                  ? "account.onboarding.goal.tooFastGain"
                  : "account.onboarding.goal.tooFast",
                {
                  percent: formatDecimal(MAX_GAIN_SHARE * 100, language),
                  rate: formatDecimal(
                    gentlePace({ draft, maintenanceKcal }),
                    language
                  ),
                }
              )
            )
        ),
      !draft.expecting &&
        (isUnderFloor || aimsUnderFloor) &&
        Warning(
          h,
          t(language, "account.onboarding.goal.underFloor", { floor })
        ),
    ],
    hint: t(language, "account.onboarding.goal.hint"),
    title: t(language, "account.onboarding.goal.title"),
  });
};

const TopRow = (
  h: Look<Message>,
  { isLeaving, step }: { readonly step: number; readonly isLeaving: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const count = { step: step + 1, total: STEPS };
  const back = t(language, "common.back");

  return h.view
    .style({
      alignItems: "center",
      flexDirection: "row",
      justifyContent: "space-between",
      paddingHorizontal: space.sm,
    })
    .children(
      Tap(h, {
        disabled: isLeaving,
        id: "back",
        onPress: Message.PressedBack(),
      })
        .prop("accessibilityLabel", back)
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: 2,
          minHeight: 44,
          minWidth: 90,
        })
        .children(
          Icon({
            color: color.accentText,
            name: "back",
            size: 20,
            weight: "bold",
          }),
          Text(h, "body", "accentText")
            .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
            .children(back)
        ),
      h.view.style({ flexDirection: "row", gap: 4, width: 84 }).children(
        Arr.makeBy(STEPS, (index) =>
          h.view.key(String(index)).style({
            backgroundColor: index <= step ? color.accent : color.track,
            borderRadius: radius.pill,
            flex: 1,
            height: 4,
          })
        )
      ),
      Text(h, "caption", "inkSecondary")
        .props({
          accessibilityLabel: t(
            language,
            "account.onboarding.stepLabel",
            count
          ),
          maxFontSizeMultiplier: LARGEST_IN_BAR,
        })
        .style({
          minWidth: 90,
          paddingRight: space.sm,
          textAlign: "right",
        })
        .children(t(language, "account.onboarding.stepCount", count))
    );
};

/** The figure the three questions were for, before they commit to it. */
const BudgetPreview = (
  h: Look<Message>,
  { isSaved, kcal }: { readonly kcal: number; readonly isSaved: boolean }
) => {
  const { language } = h.reads.app;

  return h.view
    .prop("accessibilityLiveRegion", "polite")
    .style({ flex: 1 })
    .children(
      Text(h, "caption", "inkSecondary")
        .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
        .children(
          t(
            language,
            isSaved
              ? "account.dailyGoal"
              : "account.onboarding.dailyGoalWouldBe"
          )
        ),
      Text(h, "figure")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.6,
          numberOfLines: 1,
        })
        .children(
          formatKcal(kcal, language),
          Text(h, "meta", "inkSecondary").children("\u00A0cal")
        )
    );
};

const Model = Schema.Struct({
  step: Schema.Int,
  /** Null until the phone has said what year it is. */
  asked: Schema.NullOr(
    Schema.Struct({
      draft: ProfileDraft,
      moment: PhoneTime,
      /** Whether the pace, and the target, are ones they picked. */
      picksPace: Schema.Boolean,
      picksTarget: Schema.Boolean,
    })
  ),
  /** Health's sheet only opens from its own card, never over a question. */
  health: Schema.Literals(["hidden", "offered", "asking"]),
  saving: Schema.Literals(["no", "now", "failed", "done"]),
  /** What was sent by the last Finish. */
  sent: Schema.NullOr(ProfileDraft),
});

/**
 * Whether what the page shows is what was sent: it is left on nothing else, or
 * they would find another goal than the one they saw last.
 */
const isStillSaid = ({ asked, sent }: typeof Model.Type): boolean =>
  Equal.equals(asked?.draft, sent);

/** Once it is saved, or about to be, there is nothing to go back to. */
const isLeaving = ({ saving }: Pick<typeof Model.Type, "saving">): boolean =>
  saving === "now" || saving === "done";

/** Three questions, for the figure every screen is about. */
export const OnboardingPage = Native.component({
  name: "OnboardingPage",
  props: Schema.Struct({
    /** Whether another screen is over it. */
    covered: Schema.Boolean,
  }),
  model: Model,
  message: Message,
  reads: { app: Ambient },
}).make({
  // Android's own Back would leave the app, and lose the answers.
  subscriptions: ({ props }) => [
    !props.covered && BackHandler.onPress(Message.PressedBack()),
  ],
  init: ($) =>
    $.set({
      asked: null,
      health: "hidden",
      saving: "no",
      sent: null,
      step: 0,
    }).run(
      ReadTime.make().pipe(Command.map((moment) => Message.Started({ moment })))
    ),
  update: {
    Changed: ($, { change }) =>
      $.evolve({
        asked: (asked) =>
          asked === null
            ? null
            : {
                ...asked,
                ...asking(changed({ change, draft: asked.draft }), {
                  ...picksAfter(change, asked),
                  now: asked.moment.now,
                }),
              },
      }),
    Ended: ($) =>
      isStillSaid($.model)
        ? $.run(StartFrom.make({ route: AppRoute.Tabs() }).pipe(Command.asNoop))
        : $.evolve({ saving: "no" }),
    Held: ($) =>
      isStillSaid($.model)
        ? $.evolve({ saving: "done" }).run(LetRead.make())
        : $.evolve({ saving: "no" }),
    NotSaved: ($) => $.evolve({ saving: "failed" }),
    PressedBack: ($) => {
      if (isLeaving($.model)) {
        return $.model;
      }

      return $.model.step === 0
        ? // The consent took this page's place: there is nothing under it.
          $.run(AppRoute.Welcome.replace().pipe(Command.asNoop))
        : $.evolve({ step: Num.decrement });
    },
    PressedConnect: ($) =>
      $.evolve({ health: "asking" }).run(
        ConnectBody.make().pipe(Command.map(Message.ReadBody))
      ),
    PressedNext: ($) => {
      const { asked, saving, step } = $.model;

      if (step < STEPS - 1) {
        return $.evolve({ step: Num.increment });
      }

      return asked === null || saving === "now"
        ? $.model
        : $.evolve({ saving: "now", sent: () => asked.draft }).run(
            SaveProfile.make({
              said: asked.draft,
              timeZone: asked.moment.zone,
            }).pipe(
              Command.match({
                onFailure: () => Message.NotSaved(),
                onSuccess: (version) => Message.Taken({ version }),
              })
            )
          );
    },
    ReadBody: ($, { body, offered }) => {
      const read = $.evolve({
        asked: (asked) =>
          asked === null || body === null
            ? asked
            : {
                ...asked,
                ...asking(filled(asked.draft, body), {
                  ...asked,
                  now: asked.moment.now,
                }),
              },
        health: offered ? "offered" : "hidden",
      });

      // Connected just now, the days before can already count.
      return $.model.health === "asking" && body !== null
        ? read.run(ReadHealth.make().pipe(Command.asNoop))
        : read;
    },
    Started: ($, { moment }) =>
      $.evolve({
        asked: () => ({
          ...asking(start(moment.now), {
            now: moment.now,
            picksPace: false,
            picksTarget: false,
          }),
          moment,
        }),
      }).run(ReadBody.make().pipe(Command.map(Message.ReadBody))),
    Taken: ($, { version }) =>
      $.run(
        HoldProfile.make({ version }).pipe(Command.map(() => Message.Held()))
      ),
  },
  view: (h, { asked, health, saving, step }) => {
    const { insets, language, largeText, scheme } = h.reads.app;
    const { color, space } = theme(scheme);

    if (asked === null) {
      return Opening(h);
    }

    const { draft, moment } = asked;
    const { now } = moment;
    const hints = hintsOf(draft, { language, now });
    const isLast = step === STEPS - 1;
    const kcal =
      budgetOf({ adjustKcal: 0, draft, now, usualMovingKcal: null })
        ?.baseKcal ?? 0;

    // Before Finish: this page is left a second after it. In large text it
    // scrolls with the questions, which keep most of the screen.
    const sources = SourcesLink(h, { props: { look: "line" } });

    const page = h.view
      .style({
        backgroundColor: color.background,
        flex: 1,
        paddingTop: insets.top + space.xs,
      })
      .children(
        TopRow(h, {
          isLeaving: isLeaving({ saving }),
          step,
        }),
        h.scroll
          .key(String(step))
          .props({
            automaticallyAdjustKeyboardInsets: true,
            keyboardDismissMode: "interactive",
            keyboardShouldPersistTaps: "handled",
          })
          .style({ flex: 1 })
          .contentContainerStyle({
            gap: space.xl,
            paddingBottom: space.xl,
            paddingHorizontal: space.screen,
            paddingTop: space.md,
          })
          .children(
            step === 0 && WhoStep(h, { draft, hints }),
            step === 0 &&
              health !== "hidden" &&
              HealthCard(h, health === "asking"),
            step === 1 && BodyStep(h, { draft, hints }),
            isLast && GoalStep(h, { draft, hints, now }),
            isLast && largeText && sources
          ),
        h.view
          .style({
            gap: space.sm,
            paddingBottom: insets.bottom + space.sm,
            paddingHorizontal: space.screen,
            paddingTop: space.sm,
          })
          .children(
            saving === "failed" &&
              Text(h, "caption", "danger")
                .prop("accessibilityLiveRegion", "polite")
                .style({ paddingHorizontal: space.lg, textAlign: "center" })
                .children(t(language, "account.onboarding.saveFailed")),
            isLast && !largeText && sources,
            h.view
              .style({
                alignItems: "center",
                flexDirection: "row",
                gap: space.md,
              })
              .children(
                isLast &&
                  BudgetPreview(h, { isSaved: saving === "done", kcal }),
                Button(h, {
                  disabled:
                    !isReady({ draft, hints, now, step }) || saving === "done",
                  id: "next",
                  label: t(
                    language,
                    isLast ? "account.onboarding.finish" : "common.continue"
                  ),
                  loading: saving === "now",
                  onPress: Message.PressedNext(),
                }).style(isLast ? {} : { flex: 1 })
              )
          )
      );

    return AboveKeyboard(h, page);
  },
});
