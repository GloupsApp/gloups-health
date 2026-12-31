import * as Native from "@effect/ui-native/Native";
import type { DayPoint, Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Segmented } from "#kit/Segmented";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { AppRoute } from "../../routes.ts";
import { Report } from "../progress.ts";
import { Targets } from "../queries/ReadProgress.ts";
import { TargetLine } from "./TargetLine.ts";

/** Where the objective is, and how far over it a bar may go. */
const TARGET_HEIGHT = 60;
const BARS_HEIGHT = TARGET_HEIGHT + 24;

const Span = Schema.Literals([7, 30]);

const Message = UiSchema.TaggedEnum({
  PickedSpan: { span: Span },
  PressedAsk: {},
});

const LINES = [
  { key: "proteinG", tone: "protein", word: "protein" },
  { key: "carbG", tone: "carb", word: "carbs" },
  { key: "fatG", tone: "fat", word: "fat" },
  { key: "fiberG", tone: "fiber", word: "fiber" },
] as const;

const meanOf = (values: readonly number[]): number =>
  Option.getOrElse(Num.divide(Num.sumAll(values), values.length), () => 0);

/** Days before the account were never written: they are left out. */
const daysOf = ({ month, startedOn }: Progress): readonly DayPoint[] =>
  Arr.filter(month, ({ date }) => date >= startedOn);

/** Whether anything was written, so there is something to average. */
export const hasMacros = (report: Progress): boolean =>
  Arr.some(daysOf(report), ({ logged }) => logged);

/** How high a day stands, with the objective always at the same height. */
export const barHeight = (
  { consumedKcal, logged }: Pick<DayPoint, "consumedKcal" | "logged">,
  targetKcal: number
): number => {
  if (!logged) {
    return 8;
  }

  const height =
    targetKcal > 0
      ? Math.round((consumedKcal * TARGET_HEIGHT) / targetKcal)
      : 0;

  return Num.clamp(height, { maximum: BARS_HEIGHT, minimum: 3 });
};

const Line = <Msg>(
  h: Look<Msg>,
  {
    average,
    line: { key, tone, word },
    target,
  }: {
    readonly line: (typeof LINES)[number];
    readonly average: number;
    readonly target: number;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);
  const share = target === 0 ? 0 : Math.min(1, average / target);

  return h.view
    .key(key)
    .style({ gap: 5 })
    .children(
      h.view
        .style({
          alignItems: "baseline",
          flexDirection: "row",
          justifyContent: "space-between",
        })
        .children(
          Text(h, "label", "inkSecondary").children(
            t(language, `home.progress.macros.${word}`)
          ),
          Text(h, "label")
            .style({ fontSize: 16 })
            .children(`${Math.round(average)} / ${Math.round(target)}\u00A0g`)
        ),
      h.view
        .style({
          backgroundColor: color.surface,
          borderRadius: radius.pill,
          height: 6,
          overflow: "hidden",
        })
        .children(
          h.view.style({
            backgroundColor: color[tone],
            height: "100%",
            width: `${share * 100}%`,
          })
        )
    );
};

/** Thirty days, one bar each. Seven are already drawn by the week above. */
const Daily = <Msg>(h: Look<Msg>, days: readonly DayPoint[]) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);
  const target = Math.round(
    meanOf(Arr.map(days, ({ budgetKcal }) => budgetKcal))
  );

  return h.view.style({ gap: 6 }).children(
    h.view
      .style({
        alignItems: "baseline",
        flexDirection: "row",
        justifyContent: "space-between",
      })
      .children(
        Text(h, "label", "inkSecondary").children(
          t(language, "home.progress.macros.daily")
        ),
        Text(h, "label", "inkTertiary").children(
          t(language, "home.progress.macros.goal", {
            kcal: formatKcal(target, language),
          })
        )
      ),
    h.view.style({ height: BARS_HEIGHT, justifyContent: "flex-end" }).children(
      TargetLine(h, TARGET_HEIGHT),
      h.view
        .style({ alignItems: "flex-end", flexDirection: "row", gap: 2 })
        .children(
          Arr.map(days, (day) =>
            h.view.key(day.date).style({
              backgroundColor: day.logged ? color.accent : color.track,
              borderRadius: 3,
              flex: 1,
              height: barHeight(day, target),
            })
          )
        )
    )
  );
};

/** The macros, then the days one by one, under the week they belong to. */
export const Macros = Native.component({
  name: "Macros",
  props: Schema.Struct({ report: Report, targets: Targets }),
  model: Schema.Struct({ span: Span }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ span: 7 }),
  update: {
    PickedSpan: ($, { span }) => $.evolve({ span: () => span }),
    // Written for the person to read and send: only sending uses a question.
    PressedAsk: ($) =>
      $.run(
        AppRoute.Coach.push({
          search: { ask: t($.reads.app.language, "home.progress.macros.ask") },
        }).pipe(Command.asNoop)
      ),
  },
  view: (h, { span }) => {
    const { hairline, language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { report, targets } = h.props;
    const all = daysOf(report);
    const days = Arr.takeRight(all, span);
    const logged = Arr.filter(days, (day) => day.logged);
    const ask = t(language, "home.coach.ask");

    return h.view
      .style({
        borderTopColor: color.line,
        borderTopWidth: hairline,
        gap: 14,
        marginLeft: space.lg,
        paddingBottom: space.lg,
        paddingRight: space.lg,
        paddingTop: space.md,
      })
      .children(
        all.length > 7 &&
          Segmented(h, {
            compact: true,
            id: "span",
            onPick: (picked: typeof Span.Type) =>
              Message.PickedSpan({ span: picked }),
            options: Arr.map(Span.literals, (value) => ({
              label: t(language, "home.progress.macros.days", {
                n: Math.min(value, all.length),
              }),
              value,
            })),
            role: "tab",
            value: span,
          }),
        Arr.map(LINES, (line) =>
          Line(h, {
            average: meanOf(Arr.map(logged, (day) => day[line.key])),
            line,
            target: targets[line.key],
          })
        ),
        span === 30 && Daily(h, days),
        Tap(h, { id: "ask", onPress: Message.PressedAsk() })
          .prop("accessibilityLabel", ask)
          .style({
            alignItems: "center",
            alignSelf: "center",
            flexDirection: "row",
            gap: 6,
            minHeight: 44,
          })
          .children(
            Icon({ color: color.accentText, name: "sparkles", size: 15 }),
            Text(h, "label", "accentText").children(ask)
          )
      );
  },
});
