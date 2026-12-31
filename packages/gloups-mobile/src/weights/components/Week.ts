import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import type { DayPoint, Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { Report } from "../progress.ts";
import { Recap } from "./Recap.ts";
import { TargetLine } from "./TargetLine.ts";

/** Monday first, as the week is drawn. */
const WEEK = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const BARS_HEIGHT = 72;

const Message = UiSchema.TaggedEnum({ ToggledRecap: {} });

/** The report ends today. */
const todayOf = ({ month }: Progress): string => month.at(-1)?.date ?? "";

const isMonday = (report: Progress): boolean =>
  report.week.days[0]?.date === todayOf(report);

const spokenDay = (
  { budgetKcal, consumedKcal, logged }: DayPoint,
  index: number,
  language: Language
): string => {
  const day = t(language, `home.dates.weekdays.${Arr.getUnsafe(WEEK, index)}`);

  if (!logged) {
    return t(language, "home.progress.week.spokenEmpty", { day });
  }

  return t(
    language,
    consumedKcal > budgetKcal
      ? "home.progress.week.spokenOver"
      : "home.progress.week.spokenDay",
    { day, kcal: formatKcal(consumedKcal, language) }
  );
};

const Bars = <Msg>(
  h: Look<Msg>,
  { today, week }: { readonly week: Progress["week"]; readonly today: string }
) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);
  const { budgetKcal, days } = week;
  const past = Arr.filter(days, ({ date }) => date <= today);
  const tallest =
    Math.max(
      budgetKcal,
      ...Arr.map(days, ({ consumedKcal }) => consumedKcal)
    ) || 1;
  const scale = BARS_HEIGHT / tallest;

  const bar = ({ consumedKcal, date, logged }: DayPoint) =>
    date > today
      ? h.view.style({
          borderColor: color.line,
          borderRadius: 2,
          borderStyle: "dashed",
          borderWidth: 1,
          height: 6,
          width: 14,
        })
      : h.view.style({
          backgroundColor: logged ? color.accent : color.track,
          borderBottomLeftRadius: 2,
          borderBottomRightRadius: 2,
          borderTopLeftRadius: 4,
          borderTopRightRadius: 4,
          height: logged ? Math.max(4, consumedKcal * scale) : 6,
          width: 14,
        });

  return h.view
    .props({
      accessibilityLabel: t(language, "home.progress.week.chartLabel", {
        budget: formatKcal(budgetKcal, language),
        days: Arr.join(
          Arr.map(past, (day, index) => spokenDay(day, index, language)),
          ", "
        ),
      }),
      accessible: true,
      role: "img",
    })
    .style({ gap: 6 })
    .children(
      h.view.style({ height: BARS_HEIGHT }).children(
        h.view
          .style({ alignItems: "flex-end", flex: 1, flexDirection: "row" })
          .children(
            Arr.map(days, (day) =>
              h.view
                .key(day.date)
                .style({ alignItems: "center", flex: 1 })
                .children(bar(day).key(day.date > today ? "ahead" : "past"))
            )
          ),
        TargetLine(h, budgetKcal * scale)
      ),
      h.view.style({ flexDirection: "row" }).children(
        Arr.map(days, ({ date }, index) =>
          Text(h, "meta", date === today ? "accentText" : "inkSecondary")
            .key(date)
            .style({
              flex: 1,
              lineHeight: 16,
              textAlign: "center",
              // Today is told by more than its colour.
              textDecorationLine: date === today ? "underline" : "none",
            })
            .children(
              t(
                language,
                `home.progress.week.letters.${Arr.getUnsafe(WEEK, index)}`
              )
            )
        )
      )
    );
};

/** What moving more than usual gave back this week. */
const Earned = <Msg>(h: Look<Msg>, moved: readonly DayPoint[]) => {
  const { language, scheme } = h.reads.app;
  const { color, font, radius } = theme(scheme);
  const kcal = Num.sumAll(
    Arr.map(moved, ({ movedBonusKcal }) => movedBonusKcal)
  );

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.positiveSoft,
      borderRadius: 16,
      flexDirection: "row",
      gap: 10,
      padding: 12,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.positive,
          borderRadius: radius.pill,
          height: 28,
          justifyContent: "center",
          width: 28,
        })
        .children(
          Svg.Svg({ height: 14, viewBox: [0, 0, 24, 24], width: 14 }).children(
            Svg.Path.props({
              d: "M13 3 5 14h6l-1 7 8-11h-6z",
              fill: color.onPrimary,
            })
          )
        ),
      h.view.style({ flex: 1, gap: 1 }).children(
        Text(h, "label", "positiveText").children(
          t(language, "home.progress.week.earned", {
            kcal: formatKcal(kcal, language),
          })
        ),
        Text(h, "label", "positiveText")
          .style({ ...font.bodyBold, fontSize: 14 })
          .children(
            t(language, "home.progress.week.movedDays", {
              count: moved.length,
            })
          )
      )
    );
};

const Average = <Msg>(
  h: Look<Msg>,
  {
    past,
    week,
  }: { readonly week: Progress["week"]; readonly past: readonly DayPoint[] }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);

  return Text(h, "body", "inkSecondary")
    .style({ fontSize: 15, lineHeight: 21 })
    .children(
      `${t(language, "home.progress.week.averageBefore")} `,
      h.text
        .style({ ...font.bodyHeavy, color: color.ink })
        .children(`${formatKcal(week.averageKcal, language)}\u00A0cal`),
      t(language, "home.progress.week.averageAfter", {
        budget: formatKcal(week.budgetKcal, language),
        count: Arr.filter(past, ({ logged }) => logged).length,
        total: past.length,
      })
    );
};

/**
 * The week in progress, and on Mondays the one just gone. The other days that
 * one is a press away.
 */
export const Week = Native.component({
  name: "Week",
  props: Schema.Struct({ report: Report }),
  model: Schema.Struct({ recap: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) => ({ recap: isMonday($.props.report) }),
  update: { ToggledRecap: ($) => $.evolve({ recap: (shown) => !shown }) },
  view: (h, model) => {
    const { language, scheme } = h.reads.app;
    const { font, space } = theme(scheme);
    const { report } = h.props;
    const { recap, week } = report;

    if (model.recap && recap !== null) {
      return Recap(h, {
        onBack: isMonday(report) ? null : Message.ToggledRecap(),
        recap,
      });
    }

    const today = todayOf(report);
    const past = Arr.filter(week.days, ({ date }) => date <= today);
    const moved = Arr.filter(past, ({ movedBonusKcal }) => movedBonusKcal > 0);

    return h.view
      .key("week")
      .style({
        gap: space.md,
        paddingBottom: space.lg,
        paddingHorizontal: space.lg,
        paddingTop: space.xs,
      })
      .children(
        week.averageKcal > 0 && Average(h, { past, week }),
        Arr.some(past, ({ logged }) => logged)
          ? Bars(h, { today, week })
          : Text(h, "label", "inkSecondary")
              .props({ adjustsFontSizeToFit: true, numberOfLines: 1 })
              .style(font.body)
              .children(t(language, "home.progress.week.empty")),
        moved.length > 0 && Earned(h, moved),
        recap !== null &&
          Tap(h, { id: "recap", onPress: Message.ToggledRecap() })
            .style({
              alignSelf: "flex-start",
              justifyContent: "center",
              minHeight: 44,
            })
            .children(
              Text(h, "label", "accentText").children(
                t(language, "home.progress.week.recapLink")
              )
            )
      );
  },
});
