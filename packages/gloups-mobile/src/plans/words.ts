import type { Kitchen } from "@gloups/domain/rules/kitchen";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import { dual } from "effect/Function";
import * as Str from "effect/String";

import { formatFreeAgain } from "#format/format";
import { COOKING_LEVELS, DIETS } from "#format/kitchen";
import type { Written } from "#i18n/format";
import { t } from "#i18n/index";
import type { Clock } from "#i18n/language";

import { type Asked, isTooMuch, MAX_SLOTS } from "./week.ts";

const labelsOf = <Key>(
  choices: readonly {
    readonly key: Key;
    readonly label: (language: Language) => string;
  }[],
  { key, language }: { readonly key: Key; readonly language: Language }
): readonly string[] =>
  Arr.flatMap(choices, (one) => (one.key === key ? [one.label(language)] : []));

/** The kitchen in a line: who eats, how they cook, and what they leave out. */
export const kitchenLine: Written<Kitchen> = dual(
  2,
  (kitchen: Kitchen, language: Language) => {
    const { cookingLevel, diet, equipment, household, novelty } = kitchen;
    const dislikes = Str.trim(kitchen.dislikes);
    return Arr.join(
      [
        household === 1
          ? t(language, "planning.week.kitchen.justYou")
          : t(language, "planning.week.kitchen.atTable", { people: household }),
        ...labelsOf(COOKING_LEVELS, { key: cookingLevel, language }),
        t(
          language,
          novelty
            ? "planning.week.kitchen.novelty"
            : "planning.week.kitchen.classics"
        ),
        ...(equipment.length === 0
          ? [t(language, "planning.week.kitchen.noEquipment")]
          : []),
        ...(diet === "omnivore"
          ? []
          : labelsOf(DIETS, { key: diet, language })),
        ...(dislikes === ""
          ? []
          : [t(language, "planning.week.kitchen.dislikes", { dislikes })]),
      ],
      " · "
    );
  }
);

/** What the button asks for, in meals or in boxes for everyone at the table. */
export const askLabel = ({
  household,
  language,
  ...asked
}: Asked & {
  readonly household: number;
  readonly language: Language;
}): string => {
  const { meals, mode } = asked;
  const boxes = asked.boxes * household;

  if (meals + boxes === 0) {
    return t(language, "planning.week.nothingLeft");
  }

  if (isTooMuch(asked)) {
    return t(language, "planning.week.atMost", { max: MAX_SLOTS });
  }

  if (mode === "daily") {
    return t(language, "planning.week.suggest", { count: meals });
  }

  return mode === "batch"
    ? t(language, "planning.week.compose", { count: boxes })
    : t(language, "planning.week.mixedLabel", { boxes, meals });
};

const WEEK_TROUBLES = {
  error: "planning.week.error",
  full: "planning.week.full",
  quota: "planning.quotaWeek",
  usedUp: "common.usedUp",
} as const;

/** Why the last week asked for came back empty. */
export const weekTrouble = ({
  clock,
  now,
  trouble,
}: {
  readonly trouble: keyof typeof WEEK_TROUBLES;
  readonly clock: Clock;
  readonly now: number;
}): string =>
  t(clock.language, WEEK_TROUBLES[trouble], {
    time: formatFreeAgain(now, clock),
  });
