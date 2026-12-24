import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";

/** A place in the plot, in points from its top left corner. */
export const Point = Schema.Struct({ x: Schema.Finite, y: Schema.Finite });
export type Point = typeof Point.Type;

/** A hundredth of a point is finer than any screen, and keeps paths short. */
const at = ({ x, y }: Point): string => `${Num.round(x, 2)} ${Num.round(y, 2)}`;

/** A line through the points. */
export const lineThrough = (points: readonly Point[]): string =>
  points.length === 0 ? "" : `M${Arr.join(Arr.map(points, at), "L")}`;

/** A line of no length at each point, which round ends make a dot. */
export const dotsAt = (points: readonly Point[]): string =>
  Arr.join(
    Arr.map(points, (point) => `M${at(point)}h0`),
    ""
  );
