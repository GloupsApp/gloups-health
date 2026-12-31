import type { DaySummary } from "@gloups/domain/rules/day";
import type { Language } from "@gloups/domain/rules/language";
import type { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";

import { formatKcal } from "#format/format";
import { t } from "#i18n/index";

/** A question worth asking now. */
export const Suggestion = Schema.Struct({
  label: Schema.String,
  /** Set when it only starts the sentence, for the person to finish. */
  draft: Schema.optional(Schema.String),
});
export type Suggestion = typeof Suggestion.Type;

/** Under this, the day is as good as full. */
const FULL_KCAL = 150;

interface Now {
  /** The day as it stands. Null while it is not known. */
  readonly summary: Pick<
    DaySummary,
    "fasted" | "plannedKcal" | "remainingKcal"
  > | null;
  /** On the person's clock, from 0 to 24. */
  readonly hour: number;
  /** The meals they usually go without. */
  readonly skipped: readonly MealType[];
  readonly language: Language;
}

const aboutToday = ({ hour, language, skipped, summary }: Now): string[] => {
  if (summary === null) {
    return [];
  }

  const kcal = summary.remainingKcal - summary.plannedKcal;
  const left = formatKcal(kcal, language);
  const eats = (moment: MealType) =>
    !Arr.contains([...skipped, ...summary.fasted], moment);

  if (summary.remainingKcal < 0) {
    return [t(language, "planning.coach.suggestions.over")];
  }

  if (kcal < FULL_KCAL) {
    return [t(language, "planning.coach.suggestions.stillHungry")];
  }

  if (hour < 10.5 && eats("breakfast")) {
    return [t(language, "planning.coach.suggestions.breakfast", { left })];
  }

  if (hour < 14.5 && eats("lunch")) {
    return [t(language, "planning.coach.suggestions.lunch", { left })];
  }

  return [
    hour < 17.5
      ? t(language, "planning.coach.suggestions.snack")
      : t(language, "planning.coach.suggestions.dinner", { left }),
  ];
};

/**
 * What is worth asking right now: one question about the day, read from it,
 * then those about the longer run, where most of the coaching lies.
 */
export const suggestionsFor = (now: Now): Suggestion[] => {
  const { language } = now;

  return [
    ...Arr.map(aboutToday(now), (label) => ({ label })),
    { label: t(language, "planning.coach.suggestions.onTrack") },
    { label: t(language, "planning.coach.suggestions.improve") },
    {
      draft: t(language, "planning.coach.suggestions.logDraft"),
      label: t(language, "planning.coach.suggestions.log"),
    },
    { label: t(language, "planning.coach.suggestions.lastWeeks") },
  ];
};

/** Under an answer: two next steps, and never one the conversation has seen. */
export const followUps = ({
  asked,
  suggestions,
}: {
  readonly suggestions: readonly Suggestion[];
  readonly asked: readonly string[];
}): Suggestion[] =>
  Arr.take(
    Arr.filter(suggestions, ({ label }) => !Arr.contains(asked, label)),
    2
  );
