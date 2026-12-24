// Where a day's goal comes from, in the figures and words of its page.
import type { BodyState } from "@gloups/domain/Body/Body.state";
import type { DaySummary } from "@gloups/domain/rules/day";
import type { Language } from "@gloups/domain/rules/language";
import * as Str from "effect/String";

import { dateFormat } from "#i18n/format";
import { t } from "#i18n/index";

type Profile = BodyState["profile"];

/** The goal as the addition it is. Each part is a line of the page. */
export const partsOf = ({
  activeDoneKcal,
  adjustKcal,
  budgetKcal,
  deltaKcal,
  movingKcal,
  objectiveSource,
  restingKcal,
  untilRaiseKcal,
  usualMovingKcal,
  usualSource,
}: DaySummary) => ({
  adjust: adjustKcal,
  bonus:
    objectiveSource === "measured"
      ? Math.max(0, movingKcal - usualMovingKcal)
      : 0,
  delta: deltaKcal,
  done: activeDoneKcal,
  goal: budgetKcal,
  isWatched: usualSource === "watch",
  // A day so frugal that the floor had to lift it: without this line the
  // addition would not reach the goal.
  lifted: Math.max(
    0,
    budgetKcal - (restingKcal + movingKcal + deltaKcal + adjustKcal)
  ),
  resting: restingKcal,
  until: untilRaiseKcal,
  usual: usualMovingKcal,
});
export type Parts = ReturnType<typeof partsOf>;

/** Past rest, what a brisk walk burns: 2.5 MET, or 2.5 × 3.5 × kg / 200 a minute. */
const WALK_KCAL_PER_KG = (2.5 * 3.5) / 200;

/** What is left to move, said as a walk, to five minutes. Null without a weight. */
export const walkText = ({
  kcal,
  language,
  profile,
}: {
  readonly kcal: number;
  readonly language: Language;
  readonly profile: Profile;
}): string | null => {
  if (profile === null || kcal <= 0) {
    return null;
  }

  const total = Math.max(
    5,
    Math.round(kcal / (WALK_KCAL_PER_KG * profile.weightKg) / 5) * 5
  );
  const hours = Math.floor(total / 60);
  const minutes = total % 60;

  if (hours === 0) {
    return t(language, "details.activity.walk.minutes", { minutes });
  }

  return minutes === 0
    ? t(language, "details.activity.walk.hours", { hours })
    : t(language, "details.activity.walk.hoursMinutes", {
        hours,
        minutes,
        padded: Str.padStart(String(minutes), 2, "0"),
      });
};

/** When Health was last read, as a sentence. */
export const readText = ({
  language,
  locale,
  now,
  readAt,
}: {
  readonly language: Language;
  readonly locale: string;
  readonly now: number;
  /** Null if it never was. */
  readonly readAt: number | null;
}): string => {
  if (readAt === null) {
    return t(language, "details.activity.neverSynced", {
      store: t(language, "details.activity.store"),
    });
  }

  const minutes = Math.round((now - readAt) / 60_000);
  const hours = Math.round(minutes / 60);

  if (hours >= 24) {
    return t(language, "details.activity.syncedOn", {
      when: dateFormat({ day: "numeric", month: "long" }, locale).format(
        readAt
      ),
    });
  }

  const ago = () => {
    if (minutes < 1) {
      return t(language, "details.activity.ago.justNow");
    }

    return minutes < 60
      ? t(language, "details.activity.ago.minutes", { minutes })
      : t(language, "details.activity.ago.hours", { hours });
  };

  return t(language, "details.activity.syncedAgo", { when: ago() });
};
