import { Pressable } from "@effect/ui-native/kit/Pressable";
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { Curve } from "#drawings/Curve";
import { formatTargetKg } from "#format/progress-format";
import { t } from "#i18n/index";

import { AppRoute } from "../../routes.ts";
import { chartOf, curveOf } from "../chart.ts";
import { Report } from "../progress.ts";
import { curveLabel } from "../words.ts";

const HEIGHT = 128;

const Message = UiSchema.TaggedEnum({
  Measured: { width: Schema.Finite },
  Pressed: {},
});

/** The curve at a glance, with no axis. It opens the weight in full. */
export const WeightCurve = Native.component({
  name: "WeightCurve",
  props: Schema.Struct({
    report: Report,
    now: Schema.Int,
  }),
  model: Schema.Struct({ width: Schema.Finite }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ width: 0 }),
  update: {
    Measured: ($, { width }) => $.evolve({ width }),
    Pressed: ($) => $.run(AppRoute.Weight.push().pipe(Command.asNoop)),
  },
  view: (h, { width }) => {
    const { language } = h.reads.app;
    const { now, report } = h.props;

    const chart = chartOf({ height: HEIGHT, progress: report, width });

    return Pressable(h, {
      onPress: Message.Pressed(),
      props: { pressedStyle: { opacity: 0.6 } },
    })
      .on("layout", ({ layout }) => Message.Measured({ width: layout.width }))
      .props({
        accessibilityHint: t(language, "home.progress.trajectory.hint"),
        accessibilityLabel: curveLabel({ chart, language, now }),
        accessible: true,
        role: "button",
      })
      .style({ height: HEIGHT, marginTop: 12 })
      .children(
        chart !== null &&
          Curve(h, {
            props: curveOf({
              chart,
              label: (kg) => `${formatTargetKg(kg, language)} kg`,
            }),
          })
      );
  },
});
