import { Pan } from "@effect/ui-native/kit/Pan";
import * as Native from "@effect/ui-native/Native";
import { utcDay } from "@gloups/domain/rules/calendar";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Renderer from "effect/ui/Renderer";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { Curve } from "#drawings/Curve";
import { SILENT } from "#drawings/silent";
import { formatShortDay, formatTargetKg } from "#format/progress-format";
import { t } from "#i18n/index";
import { Segmented } from "#kit/Segmented";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import {
  type Chart,
  chartOf,
  curveOf,
  periodOf,
  periodsOf,
  Place,
  placeUnder,
  stepped,
  toldAt,
} from "../chart.ts";
import { ForgetScrubHint, ReadScrubHint } from "../commands.ts";
import { Report } from "../progress.ts";
import { curveLabel, readout, spokenValue } from "../words.ts";

const HEIGHT = 200;

const Message = UiSchema.TaggedEnum({
  /** The plot has its size, so where it is can be asked. */
  LaidOut: { width: Schema.Finite },
  Found: { left: Schema.Finite },
  ReadHint: { hinted: Schema.Boolean },
  PickedPeriod: { days: Schema.NullOr(Schema.Int) },
  /** A finger is on the curve, in points from the left of the screen. */
  Touched: { x: Schema.Finite },
  Lifted: {},
  Stepped: { by: Schema.Literals([1, -1]) },
});

/** The chart in the room there is. */
const chartIn = (
  progress: Progress,
  {
    days,
    width,
  }: { readonly days?: number | null | undefined; readonly width: number }
): Chart | null => chartOf({ days, height: HEIGHT, progress, width });

const Plot = Native.ref("Trajectory.plot");

const Find = Command.make("Trajectory.find", {}, () =>
  Effect.flatMap(
    Renderer.Refs.use((refs) => refs.lookup(Plot)),
    (node) =>
      Native.Host.useSync((host) => {
        const place = Option.isSome(node)
          ? host.measure(node.value)
          : undefined;

        return place === undefined
          ? Component.noop
          : Message.Found({ left: place.x });
      })
  )
);

/** Where the curve starts, the last reading when the road goes on, and where it ends. */
const Dates = <Msg>(h: Look<Msg>, chart: Chart) => {
  const { language } = h.reads.app;
  const { ahead, from, last, lastAt, shown, to, width, x } = chart;
  const lastX = x(lastAt);
  const date = (key: string, day: string) =>
    Text(h, "caption", "inkSecondary")
      .key(key)
      .style({ fontSize: 11, lineHeight: 16, position: "absolute" })
      .children(formatShortDay(day, language));

  return h.view
    .props(SILENT)
    .style({ height: 16, marginTop: 4 })
    .children(
      date("from", shown[0].date).style({ left: 0 }),
      ahead !== null &&
        lastX > 60 &&
        lastX < width - 60 &&
        date("last", last.date).style({
          left: lastX - 40,
          textAlign: "center",
          width: 80,
        }),
      to > from && date("to", utcDay(to)).style({ right: 0 })
    );
};

/**
 * The weight curve in full: the periods, the dates, and a finger that runs
 * along every reading and down the road ahead. A screen reader takes the same
 * steps by adjusting it.
 */
export const Trajectory = Native.component({
  name: "Trajectory",
  props: Schema.Struct({ report: Report, now: Schema.Int }),
  model: Schema.Struct({
    /** Of the period the person picked. Undefined until then. */
    days: Schema.Int.pipe(Schema.NullOr, Schema.optional),
    place: Schema.NullOr(Place),
    left: Schema.Finite,
    width: Schema.Finite,
    /** Whether to tell that the curve can be read with a finger. */
    hinted: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) =>
    $.set({ hinted: false, left: 0, place: null, width: 0 }).run(
      ReadScrubHint.make({}).pipe(
        Command.map((hinted) => Message.ReadHint({ hinted }))
      )
    ),
  update: {
    Found: ($, { left }) => $.evolve({ left }),
    LaidOut: ($, { width }) => $.evolve({ width }).run(Find.make({})),
    Lifted: ($) => $.evolve({ place: null }),
    PickedPeriod: ($, { days }) => $.evolve({ days, place: null }),
    ReadHint: ($, { hinted }) => $.evolve({ hinted }),
    Stepped: ($, { by }) => {
      const chart = chartIn($.props.report, $.model);

      return chart === null
        ? $.model
        : $.evolve({ place: (place) => stepped({ by, chart, place }) });
    },
    Touched: ($, { x }) => {
      const chart = chartIn($.props.report, $.model);

      if (chart === null) {
        return $.model;
      }

      const read = $.evolve({
        hinted: false,
        place: () => placeUnder({ chart, touched: x - $.model.left }),
      });

      return $.model.hinted
        ? read.run(ForgetScrubHint.make({}).pipe(Command.asNoop))
        : read;
    },
  },
  view: (h, model) => {
    const { language, scheme } = h.reads.app;
    const { color, radius } = theme(scheme);
    const { now, report } = h.props;

    const periods = periodsOf(report);
    const period = periodOf({ days: model.days, progress: report });
    const chart = chartIn(report, model);
    const told =
      chart === null || model.place === null
        ? null
        : toldAt({ chart, place: model.place });

    const plot = Pan(h, {
      onCancel: Message.Lifted(),
      onEnd: Message.Lifted(),
      onMove: ({ moveX }) => Message.Touched({ x: moveX }),
      onStart: ({ x0 }) => Message.Touched({ x: x0 }),
      // The finger keeps the curve until it lifts, even as it drifts away.
      props: { cancelable: false, threshold: 0 },
    })
      .ref(Plot)
      .on("layout", ({ layout }) => Message.LaidOut({ width: layout.width }))
      .on("accessibilityAction", ({ actionName }) =>
        Message.Stepped({ by: actionName === "increment" ? 1 : -1 })
      )
      .props({
        accessibilityActions: [{ name: "increment" }, { name: "decrement" }],
        accessibilityLabel: curveLabel({ chart, language, now }),
        accessibilityValue: {
          text:
            told === null ? undefined : spokenValue({ language, now, told }),
        },
        accessible: true,
        role: "slider",
      })
      .style({ height: HEIGHT, marginTop: 6 })
      .children(
        chart !== null &&
          Curve(h, {
            props: curveOf({
              chart,
              label: (kg) => `${formatTargetKg(kg, language)} kg`,
              told,
            }),
          })
      );

    return h.view
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        padding: 16,
        paddingTop: 12,
      })
      .children(
        periods.length > 1 &&
          h.view.style({ marginBottom: 12 }).children(
            Segmented(h, {
              compact: true,
              id: "period",
              onPick: (days: number | null) => Message.PickedPeriod({ days }),
              options: Arr.map(periods, ({ days, id }) => ({
                accessibilityLabel:
                  days === null
                    ? t(language, "home.progress.trajectory.curveWhole")
                    : t(language, "home.progress.trajectory.curveOver", {
                        spoken: t(
                          language,
                          `home.progress.trajectory.periods.${id}.spoken`
                        ),
                      }),
                label: t(
                  language,
                  `home.progress.trajectory.periods.${id}.label`
                ),
                value: days,
              })),
              role: "tab",
              value: period.days,
            })
          ),
        // At rest it reads the last reading.
        Text(h, "meta", "inkSecondary")
          .style({ minHeight: 18 })
          .children(
            chart === null
              ? ""
              : readout({
                  language,
                  told: told ?? { kind: "reading", reading: chart.last },
                })
          ),
        plot,
        chart !== null && Dates(h, chart),
        model.hinted &&
          Text(h, "caption", "inkSecondary")
            .style({ marginTop: 6 })
            .children(t(language, "home.progress.trajectory.scrubHint"))
      );
  },
});
