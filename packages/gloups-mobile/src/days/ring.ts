// What the calorie ring says of a day, in figures and in words.
import type { DaySummary } from "@gloups/domain/rules/day";
import type { Language } from "@gloups/domain/rules/language";
import { ring as COLOR } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";

import type { RingProps } from "#drawings/ring-arcs";
import { formatKcal } from "#format/format";
import { t } from "#i18n/index";

const MINUTE_MS = 60_000;
/** Older than an hour, the movement figure wears its age: it is not live. */
const STALE_MS = 60 * MINUTE_MS;

/** A part of a whole, at most the whole, and nothing when there is none. */
export const partOf = ({
  part,
  whole,
}: {
  readonly part: number;
  readonly whole: number;
}): number =>
  whole > 0 ? Num.clamp(part / whole, { maximum: 1, minimum: 0 }) : 0;

export const ringOf = ({
  now,
  readAt,
  summary,
}: {
  readonly now: number;
  /** When Health was last read, null if it never was. */
  readonly readAt: number | null;
  readonly summary: DaySummary;
}) => {
  const {
    activeDoneKcal,
    budgetKcal,
    consumedKcal,
    movingKcal,
    objectiveSource,
    plannedKcal,
    remainingKcal,
    restingKcal,
    usualMovingKcal,
    usualSource,
  } = summary;
  // The usual day is already in the goal. Only what the watch adds beyond it
  // is drawn on the day's ring, so green there always means "eat more".
  const bonusKcal =
    objectiveSource === "measured"
      ? Math.max(0, movingKcal - usualMovingKcal)
      : 0;
  const isMoved = usualSource === "watch" || activeDoneKcal > 0;
  const usualKcal = Math.max(1, usualMovingKcal);
  // What the day burns, as the activity page adds it up.
  const spentKcal = restingKcal + usualMovingKcal + bonusKcal;
  const isOver = remainingKcal < 0;
  const isPastSpent = isOver && consumedKcal > spentKcal;
  const consumed = partOf({ part: consumedKcal, whole: budgetKcal });
  const overspent = isOver
    ? partOf({ part: -remainingKcal, whole: spentKcal - budgetKcal })
    : 0;

  return {
    bonusKcal,
    isMoved,
    isOver,
    isPastSpent,
    isRaised: bonusKcal > 0,
    /** How old the movement is, in minutes, once it is too old to pass for live. */
    staleMinutes:
      isMoved && readAt !== null && now - readAt > STALE_MS
        ? Math.round((now - readAt) / MINUTE_MS)
        : null,
    spentKcal,
    drawn: {
      bonus: partOf({ part: bonusKcal, whole: budgetKcal }),
      consumed,
      // It closes exactly at what the day burns.
      halo: isPastSpent ? 1 : overspent,
      lap: partOf({ part: activeDoneKcal - usualKcal, whole: usualKcal }),
      moved: isMoved
        ? partOf({ part: activeDoneKcal, whole: usualKcal })
        : null,
      past: isPastSpent
        ? partOf({ part: consumedKcal - spentKcal, whole: budgetKcal })
        : 0,
      // Where the day lands if it goes as decided, and nothing more.
      planned: isOver
        ? 0
        : Math.min(
            1 - consumed,
            partOf({ part: plannedKcal, whole: budgetKcal })
          ),
    },
  };
};
export type RingOf = ReturnType<typeof ringOf>;

/** The part of the turn where each meal ended, but the last: the arc ends there. */
export const notchesOf = ({
  budgetKcal,
  meals,
}: DaySummary): RingProps["notches"] => {
  const [, ends] = Arr.mapAccum(
    Arr.dropRight(meals, 1),
    0,
    (eaten, { totalKcal }) => {
      const kcal = eaten + totalKcal;

      return [kcal, kcal] as const;
    }
  );

  return budgetKcal > 0
    ? Arr.takeWhile(
        Arr.map(ends, (kcal) => kcal / budgetKcal),
        (turn) => turn < 1
      )
    : [];
};

export interface Said {
  readonly summary: DaySummary;
  readonly ring: RingOf;
  readonly language: Language;
}

/** The day's figures, as every sentence about the ring writes them. */
export const figuresOf = ({ language, ring, summary }: Said) => {
  const say = (kcal: number) => formatKcal(kcal, language);

  return {
    before: say(ring.spentKcal - summary.consumedKcal),
    bonus: say(ring.bonusKcal),
    budget: say(summary.budgetKcal),
    eaten: say(summary.consumedKcal),
    left: say(summary.remainingKcal),
    moved: say(summary.activeDoneKcal),
    over: say(-summary.remainingKcal),
    past: say(summary.consumedKcal - ring.spentKcal),
    until: say(summary.untilRaiseKcal),
    usual: say(summary.usualMovingKcal),
  };
};

/** The whole ring in one sentence, for a screen reader. */
export const ringLabel = (said: Said): string => {
  const { language, ring, summary } = said;
  const { before, budget, eaten, left, over, past, ...moved } = figuresOf(said);
  const head = ring.isOver
    ? t(language, "home.ring.label.over", {
        balance: ring.isPastSpent
          ? t(language, "home.ring.label.pastSpent", { kcal: past })
          : t(language, "home.ring.label.before", { kcal: before }),
        eaten,
        over,
      })
    : t(language, "home.ring.label.left", { budget, left });

  if (!ring.isMoved) {
    return head;
  }

  const until =
    !ring.isRaised && summary.untilRaiseKcal > 0
      ? t(language, "home.ring.label.until", moved)
      : "";

  return `${head}, ${t(language, "home.ring.movedUsualLabel", moved)}${until}`;
};

/** Where the day stands, for as long as a finger holds the ring. */
export const peekText = (said: Said): string => {
  const { language, ring, summary } = said;
  const say = (key: "notMoved" | "raised" | "untilRaise" | "usual") =>
    t(language, `home.ring.peek.${key}`, figuresOf(said));

  if (!ring.isMoved) {
    return say("notMoved");
  }

  if (ring.isRaised) {
    return say("raised");
  }

  return say(summary.untilRaiseKcal > 0 ? "untilRaise" : "usual");
};

/** The way to where the goal comes from: a line, a second one, and its colour. */
export const doorOf = (said: Said) => {
  const { language, ring } = said;
  const { before, past } = figuresOf(said);

  if (!ring.isOver) {
    return {
      color: COLOR.arcStart,
      line: t(
        language,
        ring.isRaised ? "home.ring.door.active" : "home.ring.door.where"
      ),
      note: null,
    };
  }

  return ring.isPastSpent
    ? {
        color: COLOR.over,
        line: t(language, "home.ring.door.pastSpent", { kcal: past }),
        note: t(language, "home.ring.door.oneDay"),
      }
    : {
        color: COLOR.ink,
        line: t(language, "home.ring.door.losing"),
        note: t(language, "home.ring.door.before", { kcal: before }),
      };
};

/** Under the figure at the centre: its unit leads, since there is little room. */
export const centreWord = ({ language, ring, summary }: Said): string => {
  if (ring.isOver) {
    return t(language, "home.ring.centre.eaten");
  }

  return t(
    language,
    summary.consumedKcal === 0
      ? "home.ring.centre.toEat"
      : "home.ring.centre.left"
  );
};

export const stepsText = ({ language, summary }: Said): string | null =>
  summary.steps > 0
    ? t(language, "home.ring.steps", {
        steps: formatKcal(summary.steps, language),
      })
    : null;

/** Under what was moved: how old it is once it is, or the steps. */
export const movedNote = (said: Said): string | null => {
  const {
    language,
    ring: { staleMinutes },
  } = said;

  // At the least an hour, or it would pass for live.
  return staleMinutes === null
    ? stepsText(said)
    : t(language, "home.ring.agoHours", { n: Math.round(staleMinutes / 60) });
};
