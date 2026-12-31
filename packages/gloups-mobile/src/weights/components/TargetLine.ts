import { SILENT } from "#drawings/silent";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";

/**
 * The dashed line of the objective, `bottom` points over the foot of the bars.
 * iOS draws no dashed border on one side alone, so it is a drawing.
 */
export const TargetLine = <Msg>(h: Look<Msg>, bottom: number) =>
  h.view
    .props(SILENT)
    .style({
      bottom: bottom - 1,
      height: 2,
      left: 0,
      position: "absolute",
      right: 0,
      zIndex: 1,
    })
    .children(
      Svg.Svg({ height: 2, width: "100%" }).children(
        Svg.Line.props({
          stroke: theme(h.reads.app.scheme).color.inkSecondary,
          strokeDasharray: [4, 4],
          strokeWidth: 1.5,
          x1: 0,
          x2: "100%",
          y1: 1,
          y2: 1,
        })
      )
    );
