import type { DaySummary } from "@gloups/contracts";
import type { TFunction } from "i18next";

import { formatKcal } from "@/lib/format";

export const RING_SIZE = 132;
export const RING_STROKE = 14;
export const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;

export const RING_INK = "#F6EDE1";
export const RING_ARC_START = "#FFC266";
export const RING_RED = "#FF7A6B";

// Older than an hour, the movement figure wears its age so it never pretends to be live.
const STALE_MS = 60 * 60 * 1000;

const ago = (at: Date, now: Date, t: TFunction): string => {
  const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);

  return minutes < 60
    ? t("home.ring.agoMinutes", { n: minutes })
    : t("home.ring.agoHours", { n: Math.round(minutes / 60) });
};

/** A part of a whole, capped at the whole, and nothing when there is no whole. */
export const ratioOf = (part: number, whole: number): number =>
  whole > 0 ? Math.min(1, part / whole) : 0;

// The usual day is already in the objective: only what the watch adds
// beyond it is drawn on the day's ring, so green there always means "eat more".
const bonusOf = (summary: DaySummary): number =>
  summary.objectiveSource === "measured"
    ? Math.max(0, summary.movingKcal - summary.usualMovingKcal)
    : 0;

// What is planned rides just after what is eaten, thinner: it says where
// the day lands if the evening goes as decided, and nothing more.
const plannedRatioOf = (summary: DaySummary, consumedRatio: number): number =>
  summary.budgetKcal > 0
    ? Math.max(
        0,
        Math.min(1 - consumedRatio, summary.plannedKcal / summary.budgetKcal)
      )
    : 0;

export const ringModel = (
  summary: DaySummary,
  readAt: Date | null,
  now: Date
) => {
  const bonus = bonusOf(summary);
  // The inner ring fills towards the usual day, then laps it in another green.
  const moved = summary.usualSource === "watch" || summary.activeDoneKcal > 0;
  const usual = Math.max(1, summary.usualMovingKcal);
  const over = summary.remainingKcal < 0;
  // Ta dépense as the activity page adds it up: the body, the usual movement, and what the watch added.
  const spentKcal = summary.restingKcal + summary.usualMovingKcal + bonus;
  const pastSpent = over && summary.consumedKcal > spentKcal;
  const consumedRatio = ratioOf(summary.consumedKcal, summary.budgetKcal);

  return {
    activityRatio: ratioOf(bonus, summary.budgetKcal),
    bonus,
    consumedRatio,
    // The halo closes exactly at l'équilibre; only a day past it can reach here with ta dépense at or under the objective.
    haloRatio: pastSpent
      ? 1
      : ratioOf(-summary.remainingKcal, spentKcal - summary.budgetKcal),
    lapRatio: Math.min(1, Math.max(0, summary.activeDoneKcal - usual) / usual),
    moved,
    movedRatio: Math.min(1, summary.activeDoneKcal / usual),
    over,
    pastRatio: pastSpent
      ? ratioOf(summary.consumedKcal - spentKcal, summary.budgetKcal)
      : 0,
    pastSpent,
    plannedRatio: plannedRatioOf(summary, consumedRatio),
    raised: bonus > 0,
    spentKcal,
    stale:
      moved && readAt !== null && now.getTime() - readAt.getTime() > STALE_MS,
  };
};

export type Ring = ReturnType<typeof ringModel>;

export const figuresOf = (summary: DaySummary, ring: Ring) => ({
  before: formatKcal(ring.spentKcal - summary.consumedKcal),
  bonus: formatKcal(ring.bonus),
  budget: formatKcal(summary.budgetKcal),
  eaten: formatKcal(summary.consumedKcal),
  moved: formatKcal(summary.activeDoneKcal),
  past: formatKcal(summary.consumedKcal - ring.spentKcal),
  until: formatKcal(summary.untilRaiseKcal),
  usual: formatKcal(summary.usualMovingKcal),
});

export type Figures = ReturnType<typeof figuresOf>;

export const doorText = (
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  if (ring.over) {
    return ring.pastSpent
      ? t("home.ring.door.pastSpent", { kcal: figures.past })
      : t("home.ring.door.losing");
  }

  return ring.raised ? t("home.ring.door.active") : t("home.ring.door.where");
};

export const peekTextOf = (
  summary: DaySummary,
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  if (!ring.moved) {
    return t("home.ring.peek.notMoved", figures);
  }

  if (ring.raised) {
    return t("home.ring.peek.raised", figures);
  }

  return summary.untilRaiseKcal > 0
    ? t("home.ring.peek.untilRaise", figures)
    : t("home.ring.peek.usual", figures);
};

const ringHeadLabel = (
  summary: DaySummary,
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  if (!ring.over) {
    return t("home.ring.label.left", {
      budget: figures.budget,
      left: formatKcal(summary.remainingKcal),
    });
  }

  return t("home.ring.label.over", {
    balance: ring.pastSpent
      ? t("home.ring.label.pastSpent", { kcal: figures.past })
      : t("home.ring.label.before", { kcal: figures.before }),
    eaten: figures.eaten,
    over: formatKcal(-summary.remainingKcal),
  });
};

export const ringLabelOf = (
  summary: DaySummary,
  ring: Ring,
  figures: Figures,
  t: TFunction
): string => {
  const head = ringHeadLabel(summary, ring, figures, t);

  const movedPart = ring.moved
    ? `, ${t("home.ring.movedUsualLabel", figures)}`
    : "";

  const untilPart =
    ring.moved && !ring.raised && summary.untilRaiseKcal > 0
      ? t("home.ring.label.until", figures)
      : "";

  return `${head}${movedPart}${untilPart}`;
};

// One notch where each meal ended, the last one excepted: that is the tip of
// the arc, and a notch there would read as a gap.
export const notchesOf = (
  eaten: DaySummary["meals"],
  budgetKcal: number
): { id: string; x: number; y: number }[] => {
  const notches: { id: string; x: number; y: number }[] = [];
  let sofar = 0;

  for (const meal of eaten.slice(0, -1)) {
    sofar += meal.totalKcal;
    const ratio = budgetKcal > 0 ? sofar / budgetKcal : 0;

    if (ratio >= 1) {
      break;
    }

    const angle = ((-90 + 360 * ratio) * Math.PI) / 180;

    notches.push({
      id: meal.id,
      x: RING_SIZE / 2 + RING_RADIUS * Math.cos(angle),
      y: RING_SIZE / 2 + RING_RADIUS * Math.sin(angle),
    });
  }

  return notches;
};

// Sized to clear the inner ring, which leaves less room once movement is drawn.
export const figureSizeOf = (moved: boolean, long: boolean): number => {
  if (moved) {
    return long ? 22 : 28;
  }

  return long ? 28 : 34;
};

export const centreWord = (
  summary: DaySummary,
  ring: Ring,
  t: TFunction
): string => {
  if (ring.over) {
    return t("home.ring.centre.eaten");
  }

  return summary.consumedKcal === 0
    ? t("home.ring.centre.toEat")
    : t("home.ring.centre.left");
};

export const movedNote = (
  summary: DaySummary,
  ring: Ring,
  readAt: Date | null,
  now: Date,
  t: TFunction
): string | undefined => {
  if (ring.stale && readAt !== null) {
    return ago(readAt, now, t);
  }

  return summary.steps > 0
    ? t("home.ring.steps", { steps: formatKcal(summary.steps) })
    : undefined;
};

export const doorColour = (ring: Ring): string => {
  if (ring.pastSpent) {
    return RING_RED;
  }

  return ring.over ? RING_INK : RING_ARC_START;
};
