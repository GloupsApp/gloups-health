import { Pressable } from "@effect/ui-native/kit/Pressable";
import { daysBetween } from "@gloups/domain/rules/calendar";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import {
  type DateReader,
  formatArrival,
  formatDay,
  formatKg,
  formatSignedKg,
  formatTargetKg,
} from "#format/progress-format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** A step passed this recently is still worth a line, in days. */
const FRESH = 7;

type Target = NonNullable<Progress["target"]>;

/** The step passed in the last week, as a line. */
const freshLine = (
  { milestones, month }: Progress,
  reader: DateReader
): string | null =>
  Option.all({
    fresh: Arr.findLast(milestones, ({ reachedOn }) => reachedOn !== null),
    today: Arr.last(month),
  }).pipe(
    Option.flatMap(({ fresh: { kg, reachedOn }, today }) =>
      reachedOn === null || daysBetween(reachedOn, today.date) > FRESH
        ? Option.none()
        : Option.some(
            t(reader.language, "details.weight.milestonePassed", {
              day: formatDay(reachedOn, reader),
              kg,
            })
          )
    ),
    Option.getOrNull
  );

/** The step to come, or that the last reading is already past it. */
const nextLine = <Msg>(
  h: Look<Msg>,
  {
    report,
    smoothed,
    target,
  }: {
    readonly report: Progress;
    readonly smoothed: number;
    readonly target: Target;
  }
): string | null => {
  const { language } = h.reads.app;
  const current = report.latestKg ?? smoothed;

  return Arr.findFirst(
    report.milestones,
    ({ reachedOn }) => reachedOn === null
  ).pipe(
    Option.map(({ kg }) =>
      (target.kg < target.startKg ? current <= kg : current >= kg)
        ? t(language, "details.weight.weighInPassed", { kg })
        : t(language, "details.weight.nextStep", {
            kg,
            left: formatKg(Math.abs(smoothed - kg), language),
          })
    ),
    Option.getOrNull
  );
};

/** The share of the road behind, the steps along it, the next one and a fresh one. */
const Path = <Msg>(
  h: Look<Msg>,
  {
    now,
    report,
    smoothed,
    target,
  }: {
    readonly report: Progress;
    readonly smoothed: number;
    readonly target: Target;
    readonly now: number;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);
  const { kg: targetKg, startKg } = target;
  const road = startKg - targetKg;
  const start = formatTargetKg(startKg, language);
  // Rounded as it is shown: a change that reads 0.0 kg is none at all.
  const moved = Num.round(smoothed - startKg, 1);
  const share = Num.clamp((startKg - smoothed) / road, {
    maximum: 1,
    minimum: 0,
  });
  const next = moved === 0 ? null : nextLine(h, { report, smoothed, target });
  const fresh = freshLine(report, { language, now });

  return h.view
    .style({
      gap: 8,
      paddingBottom: 14,
      paddingHorizontal: 16,
      paddingTop: 12,
    })
    .children(
      h.view
        .props({
          accessibilityLabel:
            moved === 0
              ? t(language, "details.weight.pathLabel", {
                  start,
                  target: formatTargetKg(targetKg, language),
                })
              : t(language, "details.weight.pathLabelMoved", {
                  moved: formatSignedKg(moved, language),
                  start,
                  target: formatTargetKg(targetKg, language),
                }),
          accessible: true,
        })
        .style({ gap: 8 })
        .children(
          h.view
            .style({
              alignItems: "baseline",
              flexDirection: "row",
              gap: 12,
              justifyContent: "space-between",
            })
            .children(
              Text(h, "meta").children(t(language, "details.weight.path")),
              Text(h, "caption", "inkSecondary").children(
                moved === 0
                  ? t(language, "details.weight.start", { start })
                  : t(language, "details.weight.moved", {
                      moved: formatSignedKg(moved, language),
                      total: formatTargetKg(Math.abs(road), language),
                    })
              )
            ),
          h.view
            .style({
              backgroundColor: color.surface,
              borderRadius: 4,
              height: 8,
              overflow: "hidden",
            })
            .children(
              share > 0 &&
                h.view.key("behind").style({
                  backgroundColor: color.accent,
                  borderRadius: 4,
                  height: "100%",
                  width: `${share * 100}%`,
                }),
              Arr.map(report.milestones, ({ kg }) =>
                h.view.key(String(kg)).style({
                  backgroundColor: color.card,
                  bottom: 0,
                  left: `${((startKg - kg) / road) * 100}%`,
                  position: "absolute",
                  top: 0,
                  width: 2,
                })
              )
            )
        ),
      next !== null && Text(h, "caption", "inkSecondary").children(next),
      fresh !== null &&
        Text(h, "caption", "positiveText").style(font.bodyHeavy).children(fresh)
    );
};

/** When it comes, with the pace once there is a trend. */
const arrivalLine = (
  { projection, trend }: Progress,
  reader: DateReader
): string | null => {
  if (projection === null) {
    return null;
  }

  const { language } = reader;
  const arrival = Str.capitalize(formatArrival(projection, reader));

  return trend === null
    ? t(language, "details.weight.arrival", { arrival })
    : t(language, "details.weight.arrivalRate", {
        arrival,
        rate: formatSignedKg(trend.ratePerWeekKg, language),
      });
};

/** How far along the road the weight is, the next step, the target and when it comes. */
export const Road = <Msg>(
  h: Look<Msg>,
  {
    now,
    onProfile,
    report,
    target,
  }: {
    readonly report: Progress;
    readonly target: Target;
    readonly now: number;
    /** Opens the profile, where the target is. */
    readonly onProfile: Msg;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);
  // The trend, which the date is worked out from too.
  const smoothed = report.trend?.kg ?? report.latestKg;
  const arrival = arrivalLine(report, { language, now });
  const targetKg = formatTargetKg(target.kg, language);

  const separator = h.view.style({
    backgroundColor: color.line,
    height: hairline,
    marginLeft: 16,
  });

  return h.view
    .style({
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      overflow: "hidden",
    })
    .children(
      smoothed !== null && [
        Path(h, { now, report, smoothed, target }),
        separator,
      ],
      Pressable(h, {
        onPress: onProfile,
        props: { pressedStyle: { backgroundColor: color.surface } },
      })
        .props({
          accessibilityHint: t(language, "details.weight.targetHint"),
          accessibilityLabel: t(language, "details.weight.targetLabel", {
            kg: targetKg,
          }),
          accessible: true,
          role: "button",
        })
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: 8,
          minHeight: 48,
          paddingHorizontal: 16,
        })
        .children(
          Text(h, "body")
            .style({ flex: 1 })
            .children(t(language, "details.weight.target")),
          Text(h, "body", "inkSecondary").children(`${targetKg}\u00A0kg`),
          Icon({
            color: color.inkTertiary,
            name: "chevron",
            size: 14,
            weight: "bold",
          })
        ),
      arrival !== null && [
        separator,
        Text(h, "caption", "inkSecondary")
          .style({ paddingHorizontal: 16, paddingVertical: 12 })
          .children(arrival),
      ]
    );
};
