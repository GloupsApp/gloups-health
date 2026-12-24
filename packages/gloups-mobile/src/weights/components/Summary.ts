import type { PersonId } from "@gloups/domain/Person.id";
import { daysBetween } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";

import {
  formatKg,
  formatRoughArrival,
  formatShortDay,
  formatSignedKg,
  formatTargetKg,
} from "#format/progress-format";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { hasCurve } from "../chart.ts";
import { headlineOf, sinceLabel } from "../headline.ts";
import { Broken } from "./Broken.ts";
import { WeighInField } from "./WeighInField.ts";
import { WeightCurve } from "./WeightCurve.ts";

/** What the top of the card knows of the weight. */
interface Facts {
  /** The last reading, or the trend before the first one. */
  readonly current: number;
  /** The mean of 7 days, once there is a trend. */
  readonly averageKg: number | null;
  /** Since the start, rounded as it is shown, and in how long. Null when nothing moved. */
  readonly moved: { readonly kg: number; readonly since: string } | null;
  readonly last: { readonly date: string; readonly kg: number } | null;
}

const factsOf = (report: Progress, language: Language): Facts | null => {
  const { latestKg, month, target, trend, weights } = report;
  const current = latestKg ?? trend?.kg ?? null;

  if (current === null) {
    return null;
  }

  const last = Option.getOrNull(Arr.last(weights));
  // The mean of 7 days and not the trend, whose line can end below every
  // reading by today.
  const averageKg = trend === null ? null : (last?.smoothedKg ?? null);
  const today = Option.getOrNull(Arr.last(month));
  // A change that reads 0.0 kg is none at all.
  const kg =
    target === null || averageKg === null
      ? 0
      : Num.round(averageKg - target.startKg, 1);
  const since =
    target === null || today === null
      ? null
      : sinceLabel({
          days: daysBetween(target.startDate, today.date),
          language,
        });

  return {
    averageKg,
    current,
    last:
      last === null || latestKg === null
        ? null
        : { date: last.date, kg: latestKg },
    moved: kg === 0 || since === null ? null : { kg, since },
  };
};

/** The figure, the way it moved and the last reading, heard in one go. */
const spoken = (
  { averageKg, current, last, moved }: Facts,
  language: Language
): string => {
  if (averageKg === null) {
    return t(language, "home.progress.summary.weighInLabel", {
      kg: formatKg(current, language),
    });
  }

  return Arr.join(
    [
      t(language, "home.progress.summary.averageLabel", {
        kg: formatKg(averageKg, language),
      }),
      moved === null
        ? ""
        : t(language, "home.progress.summary.movedLabel", {
            kg: formatSignedKg(moved.kg, language),
            since: moved.since,
          }),
      last === null
        ? ""
        : t(language, "home.progress.summary.lastLabel", {
            date: formatShortDay(last.date, language),
            kg: formatKg(last.kg, language),
          }),
    ],
    ""
  );
};

/** Under the figure: what it is, and the day of the last reading. */
const caption = ({ averageKg, last }: Facts, language: Language): string => {
  if (averageKg === null) {
    return last === null
      ? t(language, "home.progress.summary.weighIn")
      : t(language, "home.progress.summary.weighInOn", {
          date: formatShortDay(last.date, language),
        });
  }

  return last === null
    ? t(language, "home.progress.summary.average")
    : t(language, "home.progress.summary.averageWithWeighIn", {
        date: formatShortDay(last.date, language),
        kg: formatKg(last.kg, language),
      });
};

const Reading = <Msg>(h: Look<Msg>, facts: Facts) => {
  const { language } = h.reads.app;
  const { averageKg, current, moved } = facts;

  return h.view
    .props({ accessibilityLabel: spoken(facts, language), accessible: true })
    .children(
      h.view
        .style({
          alignItems: "baseline",
          flexDirection: "row",
          gap: 12,
          justifyContent: "space-between",
        })
        .children(
          Text(h, "figureLarge")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({ flexShrink: 1 })
            .children(
              formatKg(averageKg ?? current, language),
              Text(h, "label", "inkSecondary").children("\u00A0kg")
            ),
          moved !== null &&
            Text(h, "caption", "inkSecondary").children(
              t(language, "home.progress.summary.moved", {
                kg: formatSignedKg(moved.kg, language),
                since: moved.since,
              })
            )
        ),
      Text(h, "caption", "inkSecondary").children(caption(facts, language))
    );
};

/** When the target comes, or why nobody can say. */
const Aim = <Msg>(
  h: Look<Msg>,
  {
    now,
    onProfile,
    report,
    spaced,
  }: {
    readonly report: Progress;
    readonly now: number;
    readonly onProfile: Msg;
    readonly spaced: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { font } = theme(scheme);
  const { noProjection, projection, target } = report;

  if (projection !== null && target !== null) {
    return Text(h, "label")
      .style({ ...font.body, marginTop: 8 })
      .children(
        t(language, "home.progress.summary.aimBefore", {
          kg: formatTargetKg(target.kg, language),
        }),
        h.text
          .style(font.bodyHeavy)
          .children(formatRoughArrival(projection, { language, now })),
        t(language, "home.progress.summary.aimAfter")
      );
  }

  const { line, title } = headlineOf({ language, report });

  return h.view.style({ marginTop: spaced ? 8 : 0 }).children(
    Text(h, "label").children(title),
    line !== null &&
      (noProjection === "reached"
        ? Tap(h, { id: "reached", onPress: onProfile })
            .prop("role", "link")
            .style({
              alignSelf: "flex-start",
              justifyContent: "center",
              minHeight: 44,
            })
            .children(Text(h, "meta", "accentText").children(line))
        : Text(h, "caption", "inkSecondary").children(line))
  );
};

/** The top of the page: the weight, a glance at the curve, when the target comes, and the weigh-in. */
export const Summary = <Msg>(
  h: Look<Msg>,
  {
    now,
    onProfile,
    person,
    report,
  }: {
    readonly person: PersonId;
    readonly report: Progress;
    readonly now: number;
    /** Opens the profile, where the goal is. */
    readonly onProfile: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);
  const facts = factsOf(report, language);

  return h.view
    .style({
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      marginTop: 12,
      paddingHorizontal: 16,
      paddingVertical: 14,
    })
    .children(
      facts !== null && Reading(h, facts),
      hasCurve(report) &&
        WeightCurve(h, {
          fallback: () => Broken(h),
          props: { now, report },
        }),
      Aim(h, { now, onProfile, report, spaced: facts !== null }),
      WeighInField(h, { fallback: () => Broken(h), props: { person } })
    );
};
