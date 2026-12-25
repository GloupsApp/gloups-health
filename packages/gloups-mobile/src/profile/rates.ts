import type { Language } from "@gloups/domain/rules/language";
import {
  dailyDeltaKcal,
  MAX_SAFE_DEFICIT_RATIO,
  MIN_BUDGET_KCAL,
} from "@gloups/domain/rules/nutrition";
import { project } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";

import { formatKcal } from "#format/format";
import { formatDay } from "#format/progress-format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";

import { isTooFast, type ProfileDraft, RATES } from "./draft.ts";

/** A pace to pick: what it costs a day, and where it leads. */
export interface Rate {
  readonly kgPerWeek: number;
  readonly label: string;
  readonly detail: string;
  /** The pace, when its label is the day it arrives. */
  readonly aside: string | null;
  readonly warning: string | null;
  /** The day it arrives, null when it never does. */
  readonly arrival: string | null;
}

interface Asked {
  readonly draft: ProfileDraft;
  readonly language: Language;
  /** What this body spends on an ordinary day, 0 while it is not known. */
  readonly maintenanceKcal: number;
  readonly now: number;
}

/**
 * The rates to pick from. One past a quarter of what the body spends, or too
 * quick a gain, says so before it is touched.
 */
export const ratesOf = ({
  draft,
  language,
  maintenanceKcal,
  now,
}: Asked): readonly Rate[] => {
  const isLosing = draft.goal === "lose";

  return Arr.map(RATES, (rate) => {
    const paced = { ...draft, rateKgPerWeek: rate };
    const asked = Math.round(Math.abs(dailyDeltaKcal(draft.goal, rate)));
    // A loss stops at the floor, so a day may give up less than the rate asks.
    const daily = isLosing
      ? Num.clamp(maintenanceKcal - MIN_BUDGET_KCAL[draft.sex], {
          maximum: asked,
          minimum: 0,
        })
      : asked;
    const share = isLosing && maintenanceKcal > 0 ? daily / maintenanceKcal : 0;
    // The curve the progress tab draws, run at this pace from today's weight.
    const real = (rate * daily) / Math.max(asked, 1);
    const reached =
      draft.targetWeightKg === null || real <= 0
        ? null
        : project(
            draft.weightKg,
            isLosing ? -real : real,
            draft.targetWeightKg,
            draft.activityLevel,
            now
          );
    const arrival =
      reached === null ? null : formatDay(reached.onDate, { language, now });
    const pace = t(language, "account.profile.rates.perWeek", {
      rate: formatDecimal(rate, language),
    });
    const kcal = formatKcal(daily, language);
    const detail = () => {
      if (!isLosing) {
        return t(language, "account.profile.rates.more", { kcal });
      }

      return maintenanceKcal === 0
        ? t(language, "account.profile.rates.less", { kcal })
        : t(language, "account.profile.rates.lessShare", {
            kcal,
            percent: Math.round(share * 100),
          });
    };

    return {
      arrival,
      aside: arrival === null ? null : pace,
      detail: detail(),
      kgPerWeek: rate,
      label:
        arrival === null
          ? pace
          : t(language, "account.profile.rates.byDate", { date: arrival }),
      warning:
        share > MAX_SAFE_DEFICIT_RATIO ||
        (!isLosing && isTooFast({ draft: paced, maintenanceKcal }))
          ? t(language, "account.profile.rates.tooFast")
          : null,
    };
  });
};
