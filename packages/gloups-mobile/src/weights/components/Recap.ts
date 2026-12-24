import type { Language } from "@gloups/domain/rules/language";
import { RECAP_MIN_DAYS, type WeekRecap } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";

import { SourcesLink } from "#cards/SourcesLink";
import { formatKcal } from "#format/format";
import { formatShortDay, formatSignedKg } from "#format/progress-format";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

const STRENGTH = {
  all_logged: "allLogged",
  better_trend: "betterTrend",
  on_target: "onTarget",
  protein_best: "proteinBest",
} as const satisfies Record<NonNullable<WeekRecap["strength"]>, string>;

const SUGGESTION = {
  gaps: "gaps",
  hunger: "hunger",
  hunger_protein: "hungerProtein",
  hunger_snack: "hungerSnack",
  over_budget: "overBudget",
} as const satisfies Record<NonNullable<WeekRecap["suggestion"]>, string>;

const averageLine = (
  { averageKcal, budgetKcal, hungryEvenings }: WeekRecap,
  language: Language
): string => {
  const average = t(language, "home.progress.week.recap.average", {
    budget: formatKcal(budgetKcal, language),
    kcal: formatKcal(averageKcal, language),
  });

  return hungryEvenings === 0
    ? average
    : `${average} ${t(language, "home.progress.week.recap.hungry", { count: hungryEvenings })}`;
};

const tryLine = (
  { suggestion, suggestionMoment }: WeekRecap,
  language: Language
): string | null =>
  suggestion === null
    ? null
    : t(
        language,
        `home.progress.week.suggestion.${SUGGESTION[suggestion]}`,
        // Only the one on portions names a moment.
        {
          moment: t(
            language,
            `home.progress.week.moment.${suggestionMoment ?? "dinner"}`
          ),
        }
      );

/** The week just gone, read once. */
export const Recap = <Msg>(
  h: Look<Msg>,
  {
    onBack,
    recap,
  }: {
    readonly recap: WeekRecap;
    /** Goes back to the week in progress. Null when it is all there is to see. */
    readonly onBack: Msg | null;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { font, space } = theme(scheme);
  const { completeDays, loggedDays, strength, trendDeltaKg, weekOf } = recap;
  const suggestion = tryLine(recap, language);
  const previous = Arr.filter(recap.previous, Predicate.isNotNull);

  const labelled = (label: string, text: string) =>
    Text(h, "body").children(
      h.text
        .style(font.bodyHeavy)
        .children(t(language, "home.progress.week.recap.labelled", { label })),
      text
    );

  const read = [
    trendDeltaKg !== null &&
      Text(h, "heading")
        .style({ ...font.displayHeavy, fontSize: 24, lineHeight: 30 })
        .children(
          t(language, "home.progress.week.recap.delta", {
            kg: formatSignedKg(trendDeltaKg, language),
          })
        ),
    Text(h, "body", "inkOnSurface").children(averageLine(recap, language)),
    strength !== null &&
      labelled(
        t(language, "home.progress.week.recap.strengthLabel"),
        t(language, `home.progress.week.strength.${STRENGTH[strength]}`)
      ),
    suggestion !== null &&
      labelled(t(language, "home.progress.week.recap.tryLabel"), suggestion),
    suggestion !== null && SourcesLink(h, { props: { look: "line" } }),
  ];

  return h.view
    .key("recap")
    .style({
      gap: space.sm,
      paddingBottom: space.lg,
      paddingHorizontal: space.lg,
      paddingTop: space.xs,
    })
    .children(
      h.view
        .style({
          alignItems: "baseline",
          flexDirection: "row",
          justifyContent: "space-between",
        })
        .children(
          Text(h, "label", "inkSecondary").children(
            t(language, "home.progress.week.recap.weekOf", {
              date: formatShortDay(weekOf, language),
            })
          ),
          Text(h, "label", "inkTertiary").children(
            t(language, "home.progress.week.recap.loggedOf", {
              count: loggedDays,
            })
          )
        ),
      completeDays < RECAP_MIN_DAYS
        ? Text(h, "body", "inkOnSurface").children(
            t(language, "home.progress.week.recap.thin")
          )
        : read,
      previous.length > 0 &&
        Text(h, "body", "inkTertiary")
          .style({ fontSize: 15, lineHeight: 20 })
          .children(
            t(language, "home.progress.week.recap.previous", {
              values: Arr.join(
                Arr.map(
                  previous,
                  (kg) => `${formatSignedKg(kg, language)}\u00A0kg`
                ),
                " · "
              ),
            })
          ),
      onBack !== null &&
        Tap(h, { id: "current", onPress: onBack })
          .style({
            alignSelf: "flex-start",
            justifyContent: "center",
            minHeight: 44,
          })
          .children(
            Text(h, "label", "accentText").children(
              t(language, "home.progress.week.recap.current")
            )
          )
    );
};
