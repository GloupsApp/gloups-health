// react-native-svg's native views, without its React elements. Those translate
// SVG for native: `test/native-svg.test.ts` holds this file to the same words.
import * as Native from "@effect/ui-native/Native";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";

/** Something a `Defs` holds, by its `id`. */
export type Reference = `url(#${string})`;
/** A colour, `none`, or a {@link Reference}. */
export type Paint = Native.Color;

export interface ShapeProps {
  readonly fill?: Paint | undefined;
  readonly fillOpacity?: number | undefined;
  readonly fillRule?: "evenodd" | "nonzero" | undefined;
  readonly stroke?: Paint | undefined;
  readonly strokeOpacity?: number | undefined;
  readonly strokeWidth?: number | undefined;
  readonly strokeLinecap?: "butt" | "round" | "square" | undefined;
  readonly strokeLinejoin?: "bevel" | "miter" | "round" | undefined;
  readonly strokeDasharray?: readonly number[] | undefined;
  readonly strokeDashoffset?: number | undefined;
  /** Keeps a line as thick as it says in a drawing that is stretched. */
  readonly vectorEffect?: "none" | "non-scaling-stroke" | undefined;
  readonly opacity?: number | undefined;
  /** Degrees, and the point to turn around. */
  readonly rotate?:
    | readonly [degrees: number, x: number, y: number]
    | undefined;
  readonly clipPath?: Reference | undefined;
  readonly mask?: Reference | undefined;
}

type Setter = (node: NativeNode, value: unknown, host: Native.ViewHost) => void;

/** Sets a prop under native's name and in its form, or removes it. */
const as =
  <Value>(
    name: string,
    encode: (value: Value, host: Native.ViewHost) => unknown
  ): Setter =>
  (node, value, host) => {
    host.set(
      node,
      name,
      value === undefined ? undefined : encode(value as Value, host)
    );
  };

/**
 * The same for a paint a group hands down. Native gives a shape its group's,
 * unless the shape lists the prop as its own.
 */
const inherited = <Value>(
  name: string,
  encode: (value: Value, host: Native.ViewHost) => unknown
): Setter => {
  const set = as(name, encode);

  return (node, value, host) => {
    const others = Arr.filter(
      (node.props["propList"] ?? []) as readonly string[],
      (own) => own !== name
    );

    set(node, value, host);
    host.set(
      node,
      "propList",
      value === undefined ? others : Arr.append(others, name)
    );
  };
};

const idOf = (reference: string): string => Str.slice(5, -1)(reference);

const brush = (paint: Paint, host: Native.ViewHost) => {
  if (paint === "none") {
    return null;
  }

  return Predicate.isString(paint) && Str.startsWith("url(#")(paint)
    ? { brushRef: idOf(paint), type: 1 }
    : { payload: host.color(paint), type: 0 };
};

const itself = (value: unknown) => value;
const enumerated =
  (values: Readonly<Record<string, number>>) => (value: string) =>
    values[value];

const rotation = ([degrees, x, y]: readonly [number, number, number]) => {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y];
};

const shapeProps: NonNullable<Native.ViewKind["props"]> = {
  clipPath: as("clipPath", idOf),
  fill: inherited("fill", brush),
  fillOpacity: inherited("fillOpacity", itself),
  fillRule: inherited("fillRule", enumerated({ evenodd: 0, nonzero: 1 })),
  id: as("name", itself),
  mask: as("mask", idOf),
  rotate: as("matrix", rotation),
  stroke: inherited("stroke", brush),
  strokeDasharray: inherited("strokeDasharray", itself),
  strokeDashoffset: inherited("strokeDashoffset", itself),
  strokeLinecap: inherited(
    "strokeLinecap",
    enumerated({ butt: 0, round: 1, square: 2 })
  ),
  strokeLinejoin: inherited(
    "strokeLinejoin",
    enumerated({ bevel: 2, miter: 0, round: 1 })
  ),
  strokeOpacity: inherited("strokeOpacity", itself),
  strokeWidth: inherited("strokeWidth", itself),
  vectorEffect: as(
    "vectorEffect",
    enumerated({ none: 0, "non-scaling-stroke": 1 })
  ),
};

/** A view that never sends a message, so it needs no `h`. */
const element = <Props extends object>(tag: string, kind: Native.ViewKind) =>
  Native.defineView(
    () =>
      new Native.ViewElement<
        never,
        never,
        Native.ViewEvents,
        string,
        Native.ViewProps & Props
      >(tag),
    kind
  );

const shape = <Props extends object>(
  tag: string,
  viewName: string,
  defaults?: Readonly<Record<string, unknown>>
) =>
  element<ShapeProps & Props>(tag, {
    viewName,
    defaults: (host) => ({
      ...defaults,
      // Black until a group or the shape itself says otherwise, as in SVG.
      fill: { payload: host.color("black"), type: 0 },
    }),
    props: shapeProps,
  });

/** Hands its paint, rotation, clip and mask to what it holds. */
export const G = shape("svgG", "RNSVGGroup");

export const Path = shape<{ readonly d: string }>("svgPath", "RNSVGPath");

export const Circle = shape<{
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}>("svgCircle", "RNSVGCircle", { cx: 0, cy: 0, r: 0 });

export const Ellipse = shape<{
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}>("svgEllipse", "RNSVGEllipse");

export const Rect = shape<{
  readonly x: Native.Length;
  readonly y: Native.Length;
  readonly width: Native.Length;
  readonly height: Native.Length;
  readonly rx?: number | undefined;
}>("svgRect", "RNSVGRect", { x: 0, y: 0 });

export const Line = shape<{
  readonly x1: Native.Length;
  readonly y1: Native.Length;
  readonly x2: Native.Length;
  readonly y2: Native.Length;
}>("svgLine", "RNSVGLine");

/** Holds what a drawing refers to by `id`, and draws none of it. */
export const Defs = element("svgDefs", { viewName: "RNSVGDefs" });

/** Cuts what names it to the shapes it holds. */
export const ClipPath = shape<{ readonly id: string }>(
  "svgClipPath",
  "RNSVGClipPath"
);

/** Shows what names it where the shapes it holds are white. */
export const Mask = shape<{
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}>("svgMask", "RNSVGMask", {
  // The drawing's own units, for the frame as for the shapes.
  maskContentUnits: 1,
  maskType: 0,
  maskUnits: 1,
});

type Stop = readonly [offset: number, color: Native.Color];

/** A gradient between two points of the drawing. */
export const LinearGradient = element<{
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly stops: readonly Stop[];
}>("svgLinearGradient", {
  viewName: "RNSVGLinearGradient",
  defaults: { gradientUnits: 1 },
  props: {
    id: as("name", itself),
    // One flat list, whose colours are signed numbers on both platforms.
    stops: as("gradient", (stops: readonly Stop[], host) =>
      Arr.flatMap(stops, ([offset, color]) => [
        offset,
        Number(host.color(color)) | 0,
      ])
    ),
  },
});

const root = element("svg", {
  viewName: (_, host) =>
    host.os === "ios" ? "RNSVGSvgView" : "RNSVGSvgViewAndroid",
  defaults: { backgroundColor: 0, borderWidth: 0 },
});

/**
 * A drawing of a given size. `viewBox` is the part of its plane to show, in
 * the drawing's own units; without it, one unit is one point. That part keeps its
 * proportions, in the middle of the size given, unless it is to `stretch`.
 */
export const Svg = (options: {
  readonly width: Native.Length;
  readonly height: Native.Length;
  readonly viewBox?:
    | readonly [x: number, y: number, width: number, height: number]
    | undefined;
  readonly stretch?: boolean | undefined;
}) => {
  const { height, stretch, viewBox, width } = options;

  return root.style({ height, width }).props({
    bbHeight: height,
    bbWidth: width,
    ...(viewBox !== undefined && {
      align: stretch === true ? "none" : "xMidYMid",
      meetOrSlice: 0,
      minX: viewBox[0],
      minY: viewBox[1],
      vbHeight: viewBox[3],
      vbWidth: viewBox[2],
    }),
  });
};
