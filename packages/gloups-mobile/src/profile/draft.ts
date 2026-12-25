// What the onboarding and the profile let someone say, and what the server
// would refuse of it. The figures come from the domain's own rules.
import {
  ADULT_AGE,
  ageFromBirthYear,
  dailyDeltaKcal,
  Goal,
  lowestHealthyKg,
  MAX_SAFE_DEFICIT_RATIO,
  safeGainKgPerWeek,
  safeRateKgPerWeek,
  Sex,
} from "@gloups/domain/rules/nutrition";
import { Profile, profileBudget } from "@gloups/domain/rules/profile";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Equal from "effect/Equal";
import * as Num from "effect/Number";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as UiSchema from "effect/ui/UiSchema";

/** The meals someone can go without: a snack is never missed. */
export const Moment = Schema.Literals(["breakfast", "lunch", "dinner"]);
export type Moment = typeof Moment.Type;

/** The time zone goes with it when it is saved: it is the phone's. */
export const ProfileDraft = Schema.Struct({
  ...Struct.omit(Profile.fields, ["timeZone"]),
  skippedMoments: Schema.Array(Moment),
});
export type ProfileDraft = typeof ProfileDraft.Type;

export const draftOf = (profile: Profile): ProfileDraft => ({
  ...Struct.omit(profile, ["timeZone"]),
  skippedMoments: Arr.filter(profile.skippedMoments, Schema.is(Moment)),
});

/** What they changed, and nothing else. */
export const changesIn = ({
  draft,
  from,
}: {
  readonly draft: ProfileDraft;
  readonly from: ProfileDraft;
}): Partial<ProfileDraft> =>
  Rec.filter(draft, (value, field) => !Equal.equals(value, from[field]));

/**
 * A draft over what the server holds now: they keep what they changed, and the
 * rest follows.
 */
export const rebased = ({
  draft,
  from,
  onto,
}: {
  readonly draft: ProfileDraft;
  readonly from: ProfileDraft;
  readonly onto: ProfileDraft;
}): ProfileDraft => ({
  ...onto,
  ...changesIn({ draft, from }),
});

export const RATES = [0.25, 0.5, 0.75] as const;
export const FASTEST_RATE = Arr.max(RATES, Order.Number);

/** The pace each goal starts with at the most, in kilos a week. */
export const GOAL_RATES: Readonly<Record<Goal, number>> = {
  gain: 0.25,
  lose: 0.5,
  maintain: 0,
};

/** The server's own bounds, so a button never sends what it refuses. */
export const isHeight = Num.between({ maximum: 250, minimum: 100 });
export const isWeight = Num.between({ maximum: 400, minimum: 30 });
export const OLDEST_YEAR = 1920;

/** The year someone must be born by, to be an adult this year. */
export const youngestYear = (now: number): number =>
  DateTime.getPartUtc(DateTime.makeUnsafe(now), "year") - ADULT_AGE;

/**
 * A first guess they can move: five kilos is a season's work, and never below
 * a healthy weight.
 */
export const suggestedTarget = ({
  goal,
  heightCm,
  weightKg,
}: Pick<ProfileDraft, "goal" | "heightCm" | "weightKg">): number | null => {
  if (goal === "maintain") {
    return null;
  }

  return goal === "lose"
    ? Math.max(lowestHealthyKg(heightCm), Math.round(weightKg - 5))
    : Math.round(weightKg + 5);
};

/** One thing someone says of themselves. */
export const Change = UiSchema.TaggedEnum({
  Sex: { sex: Sex },
  Expecting: { isExpecting: Schema.Boolean },
  Figure: {
    field: Schema.Literals([
      "birthYear",
      "heightCm",
      "weightKg",
      "targetWeightKg",
    ]),
    value: Schema.Finite,
  },
  Goal: {
    goal: Goal,
    /** The quickest loss their body holds. */
    safeRateKgPerWeek: Schema.Finite,
    /** Keeps the target they chose, if they did. */
    keepsTarget: Schema.Boolean,
  },
  Rate: { rateKgPerWeek: Schema.Finite },
  /** One more kilo to aim at, or one less. */
  Nudged: { byKg: Schema.Finite },
  Meal: { moment: Moment, isEaten: Schema.Boolean },
});
export type Change = typeof Change.Type;

/** One meal a day always stays: a day of three fasts is no habit to plan for. */
const MOST_SKIPPED = 2;

/** The draft once that is said. */
export const changed = ({
  change,
  draft,
}: {
  readonly change: Change;
  readonly draft: ProfileDraft;
}): ProfileDraft =>
  Change.match(change, {
    // Pregnant or breastfeeding, a goal to lose steps back to maintaining.
    Expecting: ({ isExpecting }) =>
      isExpecting && draft.goal === "lose"
        ? {
            ...draft,
            expecting: true,
            goal: "maintain" as const,
            rateKgPerWeek: 0,
            targetWeightKg: null,
          }
        : { ...draft, expecting: isExpecting },
    Figure: ({ field, value }) => ({
      ...draft,
      [field]:
        field === "birthYear" || field === "heightCm"
          ? Math.round(value)
          : value,
    }),
    Goal: ({ goal, keepsTarget, safeRateKgPerWeek: gentle }) => {
      const suggested = suggestedTarget({ ...draft, goal });

      return {
        ...draft,
        goal,
        rateKgPerWeek:
          goal === "lose"
            ? Math.min(GOAL_RATES.lose, gentle)
            : GOAL_RATES[goal],
        targetWeightKg:
          keepsTarget && goal !== "maintain"
            ? (draft.targetWeightKg ?? suggested)
            : suggested,
      };
    },
    Meal: ({ isEaten, moment }) => {
      const others = Arr.filter(
        draft.skippedMoments,
        (skipped) => skipped !== moment
      );

      return {
        ...draft,
        skippedMoments:
          isEaten || others.length >= MOST_SKIPPED
            ? others
            : Arr.append(others, moment),
      };
    },
    Nudged: ({ byKg }) => ({
      ...draft,
      targetWeightKg:
        draft.targetWeightKg === null ? null : draft.targetWeightKg + byKg,
    }),
    Rate: ({ rateKgPerWeek }) => ({ ...draft, rateKgPerWeek }),
    Sex: ({ sex }) => ({ ...draft, expecting: false, sex }),
  });

/** A draft, and what Health and the reviews measured beside it. */
interface Measured {
  readonly draft: ProfileDraft;
  readonly adjustKcal: number;
  readonly now: number;
  readonly usualMovingKcal: number | null;
}

/** The day this draft gives, null while its figures are half typed. */
export const budgetOf = ({
  draft,
  ...measured
}: Measured): ReturnType<typeof profileBudget> | null => {
  const age = ageFromBirthYear(draft.birthYear, measured.now);

  return draft.weightKg > 0 && draft.heightCm > 0 && age > 0 && age <= 120
    ? // No figure of a day depends on the clock the days are cut by.
      profileBudget({ ...measured, profile: { ...draft, timeZone: "UTC" } })
    : null;
};

/** A draft, and what this body spends on an ordinary day. */
interface Paced {
  readonly draft: ProfileDraft;
  readonly maintenanceKcal: number;
}

/**
 * Whether a loss takes too much of what this person spends a day, or a gain is
 * too much for their weight.
 */
export const isTooFast = ({
  draft: { goal, rateKgPerWeek, weightKg },
  maintenanceKcal,
}: Paced): boolean =>
  goal === "gain"
    ? rateKgPerWeek > safeGainKgPerWeek(weightKg)
    : maintenanceKcal > 0 &&
      -dailyDeltaKcal(goal, rateKgPerWeek) / maintenanceKcal >
        MAX_SAFE_DEFICIT_RATIO;

/** The fastest pace to suggest, among those there are to pick from. */
export const gentlePace = ({
  draft: { goal, weightKg },
  maintenanceKcal,
}: Paced): number =>
  Math.min(
    FASTEST_RATE,
    goal === "gain"
      ? safeGainKgPerWeek(weightKg)
      : safeRateKgPerWeek(maintenanceKcal)
  );

/**
 * The pace to start their goal with: the fastest there is to pick from that
 * does not warn, and never faster than the goal's own.
 */
export const startingPace = ({
  draft,
  now,
}: Pick<Measured, "draft" | "now">): number => {
  const budget = budgetOf({ adjustKcal: 0, draft, now, usualMovingKcal: null });

  return Math.min(
    GOAL_RATES[draft.goal],
    gentlePace({ draft, maintenanceKcal: budget?.maintenanceKcal ?? 0 })
  );
};

/** What stands between a draft and the server. */
export interface Limits {
  /** The lowest healthy weight for their height. */
  readonly floor: number;
  readonly isMinor: boolean;
  readonly isExpectingLoss: boolean;
  /** They are there, or under it: there is nothing to lose. */
  readonly isAtFloor: boolean;
  readonly aimsUnderFloor: boolean;
  /** Without a weight to aim at, there is no road to draw. */
  readonly lacksTarget: boolean;
}

export const limitsOf = ({
  draft,
  now,
}: Pick<Measured, "draft" | "now">): Limits => {
  const isLosing = draft.goal === "lose";
  const floor = lowestHealthyKg(draft.heightCm);

  return {
    aimsUnderFloor: isLosing && (draft.targetWeightKg ?? floor) < floor,
    floor,
    isExpectingLoss: isLosing && draft.expecting,
    isMinor: draft.birthYear > youngestYear(now),
    isAtFloor: isLosing && draft.weightKg <= floor,
    lacksTarget: draft.goal !== "maintain" && draft.targetWeightKg === null,
  };
};

/** Whether the server would take it. */
export const isSavable = (limits: Limits): boolean =>
  !(
    limits.isMinor ||
    limits.isExpectingLoss ||
    limits.isAtFloor ||
    limits.aimsUnderFloor ||
    limits.lacksTarget
  );
