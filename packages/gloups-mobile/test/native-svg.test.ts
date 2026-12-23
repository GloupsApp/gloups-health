// Draws the same shapes with react-native-svg's own elements and with ours,
// and expects both to tell native the same.
import "./native-views/react-native.ts";
import type * as Native from "@effect/ui-native/Native";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Record from "effect/Record";
import * as Str from "effect/String";
import { TestHost } from "effect/ui/testing";
import { type ComponentClass, createElement, type ReactElement } from "react";
import * as Vendor from "react-native-svg";

import * as Svg from "../src/native/Svg.ts";
import { draw, type Os, type Said } from "./native-views/phone.ts";

type Props = Readonly<Record<string, unknown>>;

/** What a vendor's element would tell native about itself. */
const vendor = <P extends object>(type: ComponentClass<P>, props: P): Props => {
  const { props: complete } = createElement(type, props);
  const drawn = new type(complete).render() as ReactElement<
    Record<string, unknown>
  >;

  return drawn.props;
};

/** Without what native never reads, and in one order. */
const told = (props: Props): Props =>
  Record.map(
    Record.filter(
      props,
      (value, name) =>
        value !== undefined && name !== "children" && name !== "ref"
    ),
    (value, name) =>
      name === "propList" ? Arr.sort(value as string[], Str.Order) : value
  );

const ours = (os: Os, name: string, element: Native.NoTextInput<Said>) =>
  Effect.map(
    draw(os, () => element),
    (phone) => told(phone.first(name).props)
  );

const outline = {
  fill: "none",
  stroke: "#c4000f",
  strokeDasharray: [4, 2],
  strokeDashoffset: 3,
  strokeLinecap: "round",
  strokeLinejoin: "bevel",
  strokeOpacity: 0.5,
  strokeWidth: 1.8,
} as const;

const window = { height: 24, width: 24, x: 2, y: 3 };

layer(TestHost.layer())("each shape", (it) => {
  it.effect("a path, filled and black until it says otherwise", () =>
    Effect.gen(function* () {
      const d = "M5 12.5l4.5 4.5L19 7.5";

      const plain = yield* ours("ios", "RNSVGPath", Svg.Path.props({ d }));
      const cut = yield* ours(
        "android",
        "RNSVGPath",
        Svg.Path.props({
          clipPath: "url(#plot)",
          d,
          fill: "url(#day)",
          fillOpacity: 0.22,
          fillRule: "evenodd",
          mask: "url(#cut)",
          opacity: 0.4,
        })
      );

      expect([plain, cut]).toStrictEqual([
        told(vendor(Vendor.Path, { d })),
        told(
          vendor(Vendor.Path, {
            clipPath: "url(#plot)",
            d,
            fill: "url(#day)",
            fillOpacity: 0.22,
            fillRule: "evenodd",
            mask: "url(#cut)",
            opacity: 0.4,
          })
        ),
      ]);
    })
  );

  it.effect("an outlined circle, turned around its centre", () =>
    Effect.gen(function* () {
      const circle = { cx: 14, cy: 14, r: 12, ...outline };

      const drawn = yield* ours(
        "ios",
        "RNSVGCircle",
        Svg.Circle.props({ ...circle, rotate: [-90, 14, 14] })
      );
      const { matrix, ...rest } = drawn;
      const { matrix: expected, ...others } = told(
        vendor(Vendor.Circle, { ...circle, transform: "rotate(-90 14 14)" })
      );

      expect(rest).toStrictEqual(others);
      expect(matrix).toStrictEqual(
        Arr.map(expected as number[], (value) => expect.closeTo(value, 10))
      );
    })
  );

  it.effect("the other shapes", () =>
    Effect.gen(function* () {
      const ellipse = { cx: 32, cy: 40, fill: "#eeeeee", rx: 25, ry: 14 };
      const rect = { ...window, fill: "#ffffff", rx: 3 };
      const line = { ...outline, x1: 0, x2: "100%", y1: 1, y2: 1 } as const;

      const drawn = [
        yield* ours("ios", "RNSVGEllipse", Svg.Ellipse.props(ellipse)),
        yield* ours("ios", "RNSVGRect", Svg.Rect.props(rect)),
        yield* ours("ios", "RNSVGLine", Svg.Line.props(line)),
        yield* ours("ios", "RNSVGGroup", Svg.G.props(outline)),
      ];

      expect(drawn).toStrictEqual([
        told(vendor(Vendor.Ellipse, ellipse)),
        told(vendor(Vendor.Rect, rect)),
        told(vendor(Vendor.Line, line)),
        told(vendor(Vendor.G, outline)),
      ]);
    })
  );
});

layer(TestHost.layer())("what a shape refers to", (it) => {
  it.effect("a clip and a mask", () =>
    Effect.gen(function* () {
      const clip = yield* ours(
        "ios",
        "RNSVGClipPath",
        Svg.ClipPath.props({ id: "plot" })
      );
      const mask = yield* ours(
        "ios",
        "RNSVGMask",
        Svg.Mask.props({ id: "cut", ...window })
      );

      expect([clip, mask]).toStrictEqual([
        told(vendor(Vendor.ClipPath, { id: "plot" })),
        told(
          vendor(Vendor.Mask, {
            id: "cut",
            maskUnits: "userSpaceOnUse",
            ...window,
          })
        ),
      ]);
    })
  );

  it.effect("a gradient, its colours as signed numbers", () =>
    Effect.gen(function* () {
      const ends = { id: "day", x1: 8, x2: 140, y1: 8, y2: 140 };

      const drawn = yield* ours(
        "ios",
        "RNSVGLinearGradient",
        Svg.LinearGradient.props({
          ...ends,
          stops: [
            [0, "#FFC266"],
            [1, "#EB7F3F"],
          ],
        })
      );

      expect({ ...drawn, gradientTransform: null }).toStrictEqual(
        told(
          vendor(Vendor.LinearGradient, {
            ...ends,
            children: [
              createElement(Vendor.Stop, {
                key: 0,
                offset: 0,
                stopColor: "#FFC266",
              }),
              createElement(Vendor.Stop, {
                key: 1,
                offset: 1,
                stopColor: "#EB7F3F",
              }),
            ],
            gradientUnits: "userSpaceOnUse",
          })
        )
      );
    })
  );
});

layer(TestHost.layer())("a drawing", (it) => {
  it.effect("shows its part of the plane, on each platform's view", () =>
    Effect.gen(function* () {
      const icon = Svg.Svg({
        height: 20,
        viewBox: [0, 0, 24, 24],
        width: 18,
      });

      const ios = yield* ours("ios", "RNSVGSvgView", icon);
      const android = yield* ours("android", "RNSVGSvgViewAndroid", icon);
      const {
        focusable: _focusable,
        style,
        ...asked
      } = told(
        vendor(Vendor.Svg, { height: 20, viewBox: "0 0 24 24", width: 18 })
      );

      expect(style).toContainEqual({ flex: 0, height: 20, width: 18 });
      expect(ios).toMatchObject(asked);
      expect(android).toStrictEqual(ios);
    })
  );

  it.effect(
    "stretches to its size when asked, its lines as thick as said",
    () =>
      Effect.gen(function* () {
        const slope = Svg.Svg({
          height: 32,
          stretch: true,
          viewBox: [0, 0, 230, 32],
          width: "100%",
        });
        const line = { d: "M0 28L230 4", stroke: "#ffffff", strokeWidth: 2 };

        const drawn = yield* ours("ios", "RNSVGSvgView", slope);
        const path = yield* ours(
          "ios",
          "RNSVGPath",
          Svg.Path.props({ ...line, vectorEffect: "non-scaling-stroke" })
        );
        const { align, meetOrSlice } = vendor(Vendor.Svg, {
          height: 32,
          preserveAspectRatio: "none",
          viewBox: "0 0 230 32",
          width: "100%",
        });

        expect(drawn).toMatchObject({ align, meetOrSlice });
        expect(align).toBe("none");
        expect(path).toStrictEqual(
          told(
            vendor(Vendor.Path, { ...line, vectorEffect: "non-scaling-stroke" })
          )
        );
      })
  );

  it.effect("gives a prop back to the group when the shape drops it", () =>
    Effect.gen(function* () {
      const phone = yield* draw("ios", (_h, bare) =>
        Svg.Circle.props({
          r: 5,
          stroke: "#ffffff",
          ...(bare !== true && { fill: "#ff0000" }),
        })
      );

      const before = phone.first("RNSVGCircle").props;
      yield* phone.show(true);
      const after = phone.first("RNSVGCircle").props;

      expect([before["propList"], after["propList"]]).toStrictEqual([
        expect.arrayContaining(["fill", "stroke"]),
        ["stroke"],
      ]);
      expect(after["fill"]).toStrictEqual({ payload: 0xff_00_00_00, type: 0 });
    })
  );
});
