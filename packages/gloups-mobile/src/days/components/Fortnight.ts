import * as Native from "@effect/ui-native/Native";
import { DaySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatKcal } from "#format/format";
import { dateFormat } from "#i18n/format";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import * as Svg from "#native/Svg";

const HEIGHT = 64;

const Message = UiSchema.TaggedEnum({
  Chose: { at: Schema.NullOr(Schema.Int) },
});

/**
 * The two weeks the usual day comes from, its average dashed across them, and
 * today after them: the bar that the average is compared with. A press on a
 * bar says its day.
 */
export const Fortnight = Native.component({
  name: "Fortnight",
  props: Schema.Struct({
    days: DaySummary.fields.recentActivity,
    /** What was moved today, in calories. */
    done: Schema.Finite,
    usual: Schema.Finite,
  }),
  /** Null is today, whatever number of days comes before it. */
  model: Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ at: null }),
  update: { Chose: ($, { at }) => $.evolve({ at: () => at }) },
  view: (h, { at }) => {
    const { language, locale, scheme } = h.reads.app;
    const { color } = theme(scheme);
    const { days, done, usual } = h.props;
    const weekday = dateFormat({ timeZone: "UTC", weekday: "long" }, locale);
    const today = {
      at: null,
      kcal: done,
      name: t(language, "details.activity.fortnight.today"),
      worn: true,
    };
    const before = Arr.map(days, ({ activeKcal, date, worn }, index) => ({
      at: index,
      kcal: activeKcal,
      name: weekday.format(DateTime.toEpochMillis(DateTime.makeUnsafe(date))),
      worn,
    }));
    const bars = [...before, today];
    const top = Math.max(usual, 1, ...Arr.map(bars, ({ kcal }) => kcal));
    const shown = Option.getOrElse(
      Arr.findFirst(before, (bar) => bar.at === at),
      () => today
    );
    const small = Text(h, "caption", "inkSecondary").style({ fontSize: 12 });

    return h.view.style({ gap: 6 }).children(
      Text(h, "meta", "inkSecondary").children(
        t(
          language,
          shown.worn
            ? "details.activity.fortnight.day"
            : "details.activity.fortnight.dayNotWorn",
          { day: shown.name, kcal: formatKcal(shown.kcal, language) }
        )
      ),
      h.view
        .style({
          alignItems: "flex-end",
          flexDirection: "row",
          gap: 3,
          height: HEIGHT,
        })
        .children(
          Arr.map(bars, (bar) => {
            const isShown = bar.at === shown.at;

            return Tap(h, {
              id: `bar:${bar.at}`,
              onPress: Message.Chose({ at: bar.at }),
              state: { selected: isShown },
            })
              .key(String(bar.at))
              .prop(
                "accessibilityLabel",
                t(language, "details.activity.fortnight.barLabel", {
                  day: bar.name,
                  kcal: formatKcal(bar.kcal, language),
                })
              )
              .style({
                flex: 1,
                height: HEIGHT,
                justifyContent: "flex-end",
              })
              .children(
                h.view.style({
                  backgroundColor: bar.worn ? color.accent : color.track,
                  borderRadius: 3,
                  height: Math.max(3, (bar.kcal / top) * HEIGHT),
                  opacity: isShown || bar.at === null || !bar.worn ? 1 : 0.5,
                })
              );
          }),
          // iOS draws no dashed border on a single side.
          h.view
            .style({
              bottom: (usual / top) * HEIGHT - 1,
              left: 0,
              pointerEvents: "none",
              position: "absolute",
              right: 0,
            })
            .children(
              Svg.Svg({ height: 2, width: "100%" }).children(
                Svg.Line.props({
                  stroke: color.inkSecondary,
                  strokeDasharray: [2, 3],
                  strokeWidth: 1,
                  x1: 0,
                  x2: "100%",
                  y1: 1,
                  y2: 1,
                })
              )
            )
        ),
      h.view
        .style({ flexDirection: "row", justifyContent: "space-between" })
        .children(
          small.children(t(language, "details.activity.fortnight.start")),
          small.children(t(language, "details.activity.fortnight.end"))
        )
    );
  },
});
