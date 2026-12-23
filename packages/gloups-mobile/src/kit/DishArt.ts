import type * as Native from "@effect/ui-native/Native";
import { type DishVisual, dishVisual } from "@gloups/contracts";
import type { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";

import * as Svg from "#native/Svg";

import { type Look, theme } from "./theme.ts";

const C = {
  bean: "#5E2416",
  berry: "#C2185B",
  bowl: "#F3DFC6",
  bowlShade: "#E2C7A6",
  bread: "#DDA663",
  carrot: "#F28C38",
  cheese: "#F4C152",
  chocolate: "#6B3B24",
  coffee: "#7A4A2A",
  cream: "#FBEFD9",
  crust: "#C98A45",
  curry: "#E0A030",
  glass: "#FFFFFF",
  golden: "#EFB04A",
  green: "#6FA35A",
  leaf: "#4E7F3E",
  lemon: "#F7D154",
  meat: "#8B4A2B",
  meatDark: "#6E3820",
  mug: "#E9785A",
  pan: "#4A4038",
  pasta: "#F2D38A",
  plate: "#FFF9F1",
  pot: "#C8432B",
  rice: "#FFFDF7",
  rim: "#EADBC6",
  salmon: "#F29E7F",
  sauce: "#C8432B",
  tomato: "#E4572E",
  white: "#FFFFFF",
  yolk: "#F6B93B",
};

const plate = [
  Svg.Ellipse.props({ cx: 32, cy: 40, rx: 25, ry: 14, fill: C.rim }),
  Svg.Ellipse.props({ cx: 32, cy: 38.5, rx: 21, ry: 11, fill: C.plate }),
];

/** A bowl seen from the side, with what it holds showing at the rim. */
const bowl = (content: string) => [
  Svg.Path.props({ d: "M9 30h46a23 20 0 0 1-46 0z", fill: C.bowl }),
  Svg.Path.props({
    d: "M14 42a23 20 0 0 0 36 0",
    fill: "none",
    stroke: C.bowlShade,
    strokeWidth: 2,
    strokeLinecap: "round",
  }),
  Svg.Ellipse.props({ cx: 32, cy: 30, rx: 23, ry: 6, fill: content }),
];

const ART: Readonly<Record<DishVisual, readonly Native.NoTextInput<never>[]>> =
  {
    bowl: [
      bowl(C.rice),
      Svg.Path.props({ d: "M32 25a8 4 0 0 1 16 3l-16 2z", fill: C.salmon }),
      Svg.Path.props({ d: "M16 29a8 4 0 0 1 15-4v5z", fill: "#9CC46B" }),
      Svg.Circle.props({ cx: 27, cy: 31, r: 1.4, fill: C.leaf }),
      Svg.Circle.props({ cx: 35, cy: 32, r: 1.2, fill: C.carrot }),
    ],
    burger: [
      Svg.Path.props({ d: "M14 30a18 13 0 0 1 36 0z", fill: C.bread }),
      Svg.Circle.props({ cx: 26, cy: 22, r: 0.9, fill: C.cream }),
      Svg.Circle.props({ cx: 33, cy: 20, r: 0.9, fill: C.cream }),
      Svg.Circle.props({ cx: 39, cy: 23, r: 0.9, fill: C.cream }),
      Svg.Path.props({
        d: "M12 31c3 2 5-1 8 1s5-1 8 1 5-1 8 1 5-1 8 1 4-1 8 0v1H12z",
        fill: C.green,
      }),
      Svg.Path.props({ d: "M18 33h28l-4 5-4-3H14z", fill: C.cheese }),
      Svg.Rect.props({
        x: 13,
        y: 35,
        width: 38,
        height: 6,
        rx: 3,
        fill: C.meat,
      }),
      Svg.Path.props({
        d: "M14 42h36v2a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4z",
        fill: C.bread,
      }),
    ],
    cake: [
      plate,
      Svg.Path.props({ d: "M16 38l14-16 18 6v10z", fill: C.chocolate }),
      Svg.Path.props({ d: "M16 38h32v-4H20z", fill: "#8A5134" }),
      Svg.Path.props({ d: "M30 22l18 6-4 1-15-5z", fill: C.cream }),
      Svg.Circle.props({ cx: 38, cy: 24, r: 2.6, fill: C.berry }),
    ],
    cheese: [
      plate,
      Svg.Path.props({ d: "M14 38l28-14 8 6v8z", fill: C.cheese }),
      Svg.Path.props({ d: "M14 38h36v-8l-8-6z", fill: "#F7D27A" }),
      Svg.Circle.props({ cx: 26, cy: 35, r: 2, fill: C.golden }),
      Svg.Circle.props({ cx: 38, cy: 31, r: 1.8, fill: C.golden }),
      Svg.Circle.props({ cx: 44, cy: 35, r: 1.4, fill: C.golden }),
    ],
    chicken: [
      plate,
      Svg.Ellipse.props({
        cx: 29,
        cy: 36,
        rx: 10,
        ry: 7,
        fill: C.crust,
        rotate: [-20, 29, 36],
      }),
      Svg.Path.props({
        d: "M36 33l8-6",
        stroke: C.cream,
        strokeWidth: 3.4,
        strokeLinecap: "round",
      }),
      Svg.Circle.props({ cx: 45, cy: 26, r: 2.2, fill: C.cream }),
      Svg.Circle.props({ cx: 43.5, cy: 28, r: 2.2, fill: C.cream }),
      Svg.Circle.props({ cx: 42, cy: 42, r: 3, fill: C.green }),
      Svg.Circle.props({ cx: 46, cy: 40, r: 2.4, fill: C.leaf }),
    ],
    chili: [
      bowl("#C4562F"),
      Arr.map(
        [
          [22, 29],
          [28, 31],
          [34, 28],
          [40, 30],
          [45, 28],
          [26, 27],
        ] as const,
        ([x, y]) =>
          Svg.Ellipse.props({ cx: x, cy: y, rx: 1.8, ry: 1.2, fill: C.bean })
      ),
      Svg.Path.props({ d: "M31 27c3-2 7-1 7 1s-5 2-7-1z", fill: C.cream }),
      Svg.Circle.props({ cx: 38, cy: 25, r: 1, fill: C.leaf }),
    ],
    cream: [
      Svg.Path.props({
        d: "M20 20h24l-3 28H23z",
        fill: C.glass,
        stroke: C.rim,
        strokeWidth: 1.2,
      }),
      Svg.Path.props({ d: "M22 34h20l-1.4 13H23.4z", fill: C.chocolate }),
      Svg.Path.props({ d: "M21 27h22l-.8 7H21.8z", fill: "#A86B45" }),
      Svg.Path.props({
        d: "M20 20c4-4 8 1 12-3s8 2 12 3v3H20z",
        fill: C.cream,
      }),
      Svg.Circle.props({ cx: 36, cy: 17, r: 2.4, fill: C.berry }),
    ],
    crepe: [
      plate,
      Svg.Path.props({ d: "M16 38c4-12 22-16 32-6l-10 9z", fill: "#F0C37A" }),
      Svg.Path.props({
        d: "M20 37c4-7 16-10 24-5",
        fill: "none",
        stroke: "#E0A85C",
        strokeWidth: 1.6,
        strokeLinecap: "round",
      }),
      Svg.Circle.props({ cx: 42, cy: 41, r: 2.4, fill: C.berry }),
      Svg.Circle.props({ cx: 46, cy: 39, r: 2.2, fill: C.berry }),
      Svg.Circle.props({ cx: 21, cy: 42, r: 2, fill: "#4A5FB0" }),
    ],
    croque: [
      plate,
      Svg.Rect.props({
        x: 18,
        y: 24,
        width: 28,
        height: 17,
        rx: 4,
        fill: C.bread,
      }),
      Svg.Path.props({
        d: "M18 28h28v4c-3 3-6-1-9 2s-6-1-9 1-6-1-10 1z",
        fill: C.cheese,
      }),
      Svg.Rect.props({ x: 18, y: 36, width: 28, height: 2.5, fill: "#F4A6A0" }),
      Svg.Circle.props({ cx: 26, cy: 27, r: 1.3, fill: C.crust }),
      Svg.Circle.props({ cx: 38, cy: 26, r: 1.3, fill: C.crust }),
    ],
    curry: [
      bowl(C.curry),
      Svg.Ellipse.props({ cx: 23, cy: 29, rx: 8, ry: 3.4, fill: C.rice }),
      Svg.Circle.props({ cx: 36, cy: 28, r: 2.2, fill: C.meat }),
      Svg.Circle.props({ cx: 43, cy: 30, r: 2, fill: C.meat }),
      Svg.Circle.props({ cx: 31, cy: 31, r: 1, fill: C.leaf }),
      Svg.Circle.props({ cx: 39, cy: 27, r: 1, fill: C.leaf }),
    ],
    drink: [
      Svg.Path.props({
        d: "M17 24h26v16a9 9 0 0 1-9 9h-8a9 9 0 0 1-9-9z",
        fill: C.mug,
      }),
      Svg.Path.props({
        d: "M43 28h3a5 5 0 0 1 0 10h-3",
        fill: "none",
        stroke: C.mug,
        strokeWidth: 3.4,
      }),
      Svg.Ellipse.props({ cx: 30, cy: 25, rx: 12, ry: 3, fill: C.coffee }),
      Svg.Path.props({
        d: "M24 18c1-3-1-4 0-6M30 18c1-3-1-4 0-6M36 18c1-3-1-4 0-6",
        fill: "none",
        stroke: C.rim,
        strokeWidth: 1.6,
        strokeLinecap: "round",
      }),
    ],
    eggs: [
      Svg.Circle.props({ cx: 30, cy: 35, r: 19, fill: C.pan }),
      Svg.Path.props({
        d: "M48 30l12-4",
        stroke: C.pan,
        strokeWidth: 5,
        strokeLinecap: "round",
      }),
      Svg.Path.props({
        d: "M20 33c-2-6 6-8 9-4 4-1 6 4 3 7-2 4-10 3-12-3z",
        fill: C.white,
      }),
      Svg.Circle.props({ cx: 26, cy: 33, r: 3.4, fill: C.yolk }),
      Svg.Path.props({
        d: "M31 40c0-5 7-6 9-2 3 1 2 6-2 6-3 1-7 0-7-4z",
        fill: C.white,
      }),
      Svg.Circle.props({ cx: 36, cy: 40, r: 3, fill: C.yolk }),
    ],
    fish: [
      plate,
      Svg.Path.props({
        d: "M17 37c6-7 20-8 28-2l6-4v10l-6-4c-8 6-22 5-28 0z",
        fill: C.salmon,
      }),
      Svg.Path.props({
        d: "M26 32v9M31 31v11M36 32v9",
        stroke: "#F7C2AE",
        strokeWidth: 1.4,
        strokeLinecap: "round",
      }),
      Svg.Path.props({ d: "M42 44a5 5 0 0 1 9-2z", fill: C.lemon }),
      Svg.Path.props({ d: "M14 43c2-3 5-3 6 0-2 1-4 1-6 0z", fill: C.green }),
    ],
    fruit: [
      Svg.Circle.props({ cx: 26, cy: 36, r: 12, fill: C.tomato }),
      Svg.Path.props({
        d: "M26 24c0-4 2-6 4-7",
        fill: "none",
        stroke: C.meatDark,
        strokeWidth: 2,
        strokeLinecap: "round",
      }),
      Svg.Path.props({ d: "M27 23c4-3 8-2 9 0-3 2-6 2-9 0z", fill: C.green }),
      Svg.Path.props({
        d: "M36 46c8 1 15-6 14-16-1 8-8 12-15 11z",
        fill: C.lemon,
      }),
      Svg.Circle.props({ cx: 21, cy: 32, r: 2.4, fill: "#F2877A" }),
    ],
    gratin: [
      Svg.Ellipse.props({ cx: 32, cy: 38, rx: 26, ry: 15, fill: C.pot }),
      Svg.Ellipse.props({ cx: 32, cy: 35, rx: 22, ry: 11, fill: C.golden }),
      Svg.Circle.props({ cx: 24, cy: 33, r: 2.2, fill: C.crust }),
      Svg.Circle.props({ cx: 35, cy: 31, r: 2.6, fill: C.crust }),
      Svg.Circle.props({ cx: 41, cy: 37, r: 2, fill: C.crust }),
      Svg.Circle.props({ cx: 29, cy: 39, r: 1.8, fill: C.crust }),
      Svg.Path.props({
        d: "M8 34h4M52 34h4",
        stroke: C.pot,
        strokeWidth: 4,
        strokeLinecap: "round",
      }),
    ],
    lasagna: [
      plate,
      Svg.Path.props({ d: "M16 26h28l4 5v9H20l-4-5z", fill: C.pasta }),
      Svg.Rect.props({ x: 20, y: 31, width: 28, height: 3, fill: C.sauce }),
      Svg.Rect.props({ x: 20, y: 36, width: 28, height: 2.5, fill: C.sauce }),
      Svg.Path.props({ d: "M16 26h28l4 5H20z", fill: C.golden }),
      Svg.Circle.props({ cx: 30, cy: 28.5, r: 1.5, fill: C.crust }),
      Svg.Circle.props({ cx: 38, cy: 29, r: 1.2, fill: C.crust }),
    ],
    mash: [
      Svg.Rect.props({
        x: 10,
        y: 26,
        width: 44,
        height: 22,
        rx: 8,
        fill: "#E6DCCB",
      }),
      Svg.Rect.props({
        x: 13,
        y: 28,
        width: 38,
        height: 17,
        rx: 6,
        fill: C.golden,
      }),
      Svg.Path.props({
        d: "M17 33c4 2 7-2 11 0s7-2 11 0 6-1 9 0M17 39c4 2 7-2 11 0s7-2 11 0 6-1 9 0",
        fill: "none",
        stroke: C.crust,
        strokeWidth: 1.6,
        strokeLinecap: "round",
      }),
    ],
    noodles: [
      bowl(C.pasta),
      Svg.Path.props({
        d: "M17 30c3-3 5 2 8-1s5 2 8-1 5 2 8-1 4 1 6 0",
        fill: "none",
        stroke: C.golden,
        strokeWidth: 2,
        strokeLinecap: "round",
      }),
      Svg.Circle.props({ cx: 37, cy: 28, r: 2, fill: C.green }),
      Svg.Circle.props({ cx: 28, cy: 30, r: 1.6, fill: C.carrot }),
      Svg.Path.props({
        d: "M40 26l14-16M44 27l14-15",
        stroke: C.crust,
        strokeWidth: 2,
        strokeLinecap: "round",
      }),
    ],
    pasta: [
      bowl(C.pasta),
      Svg.Path.props({
        d: "M17 29c4-4 8 3 12-1s8 3 12-1 6 2 8 0",
        fill: "none",
        stroke: C.golden,
        strokeWidth: 2.4,
        strokeLinecap: "round",
      }),
      Svg.Ellipse.props({ cx: 34, cy: 28, rx: 8, ry: 3.2, fill: C.sauce }),
      Svg.Path.props({ d: "M40 24c3-2 5-1 6 1-2 1-4 1-6-1z", fill: C.green }),
    ],
    pizza: [
      Svg.Circle.props({ cx: 32, cy: 34, r: 22, fill: C.crust }),
      Svg.Circle.props({ cx: 32, cy: 34, r: 18, fill: C.tomato }),
      Svg.Circle.props({ cx: 25, cy: 29, r: 4, fill: C.cheese }),
      Svg.Circle.props({ cx: 38, cy: 31, r: 3.5, fill: C.cheese }),
      Svg.Circle.props({ cx: 31, cy: 41, r: 4, fill: C.cheese }),
      Svg.Circle.props({ cx: 41, cy: 40, r: 2.2, fill: C.meat }),
      Svg.Circle.props({ cx: 22, cy: 38, r: 2.2, fill: C.meat }),
      Svg.Path.props({ d: "M31 30c2-3 5-3 6-1-2 2-4 2-6 1z", fill: C.green }),
    ],
    plate: [
      plate,
      Svg.Ellipse.props({ cx: 27, cy: 37, rx: 8, ry: 5, fill: C.golden }),
      Svg.Circle.props({ cx: 38, cy: 36, r: 5, fill: C.meat }),
      Svg.Circle.props({ cx: 33, cy: 41, r: 3, fill: C.green }),
      Svg.Path.props({
        d: "M10 24v14M60 24v14",
        stroke: C.rim,
        strokeWidth: 2.4,
        strokeLinecap: "round",
      }),
    ],
    porridge: [
      bowl(C.cream),
      Svg.Circle.props({ cx: 26, cy: 29, r: 2.4, fill: C.berry }),
      Svg.Circle.props({ cx: 31, cy: 28, r: 2.2, fill: "#4A5FB0" }),
      Svg.Circle.props({ cx: 40, cy: 30, r: 2.4, fill: C.berry }),
      Arr.map(
        [
          [35, 31],
          [22, 31],
          [44, 28],
          [29, 32],
        ] as const,
        ([x, y]) =>
          Svg.Rect.props({
            x,
            y,
            width: 2.4,
            height: 1.6,
            rx: 0.8,
            fill: C.crust,
          })
      ),
      Svg.Path.props({
        d: "M36 26c2-2 5-1 6 1",
        fill: "none",
        stroke: C.yolk,
        strokeWidth: 2,
        strokeLinecap: "round",
      }),
    ],
    quiche: [
      plate,
      Svg.Path.props({ d: "M14 38l30-14 6 12z", fill: C.crust }),
      Svg.Path.props({ d: "M17 37l26-11 4 9z", fill: C.cheese }),
      Svg.Circle.props({ cx: 30, cy: 33, r: 1.4, fill: C.green }),
      Svg.Circle.props({ cx: 38, cy: 31, r: 1.2, fill: C.meat }),
    ],
    salad: [
      bowl(C.green),
      Svg.Path.props({
        d: "M14 28c4-6 9-4 12-7 3 3 8 1 11 5 4-3 9 0 12 3",
        fill: C.leaf,
      }),
      Svg.Circle.props({ cx: 25, cy: 28, r: 3, fill: C.tomato }),
      Svg.Circle.props({ cx: 40, cy: 29, r: 3, fill: C.tomato }),
      Svg.Circle.props({ cx: 33, cy: 31, r: 2.6, fill: "#CFE3A8" }),
    ],
    shrimp: [
      plate,
      Arr.map([18, 28, 38], (x) =>
        Svg.Path.props({
          d: `M${x} 40a6 6 0 1 1 8-6`,
          fill: "none",
          stroke: C.carrot,
          strokeWidth: 4,
          strokeLinecap: "round",
        })
      ),
      Svg.Path.props({ d: "M44 42a4 4 0 0 1 7-2z", fill: C.lemon }),
    ],
    soup: [
      bowl("#E8843C"),
      Svg.Path.props({
        d: "M24 30c3-3 8-3 10 0s6 2 7-1",
        fill: "none",
        stroke: C.cream,
        strokeWidth: 2.2,
        strokeLinecap: "round",
      }),
      Svg.Circle.props({ cx: 43, cy: 28, r: 1.2, fill: C.leaf }),
      Svg.Circle.props({ cx: 21, cy: 31, r: 1, fill: C.leaf }),
    ],
    steak: [
      plate,
      Svg.Path.props({
        d: "M18 34c2-6 14-7 20-3 4 3 2 10-6 10-8 1-16-1-14-7z",
        fill: C.meat,
      }),
      Svg.Path.props({
        d: "M22 33l12 5M24 30l12 5",
        stroke: C.meatDark,
        strokeWidth: 1.4,
        strokeLinecap: "round",
      }),
      Arr.map([40, 43, 46], (x, index) =>
        Svg.Rect.props({
          x,
          y: 32 + index,
          width: 2.6,
          height: 10,
          rx: 1.3,
          fill: C.golden,
          rotate: [12, x, 37],
        })
      ),
    ],
    stew: [
      Svg.Path.props({
        d: "M10 28h44v10a14 12 0 0 1-14 12H24a14 12 0 0 1-14-12z",
        fill: C.pot,
      }),
      Svg.Path.props({
        d: "M6 32h4M54 32h4",
        stroke: C.pot,
        strokeWidth: 4,
        strokeLinecap: "round",
      }),
      Svg.Ellipse.props({ cx: 32, cy: 28, rx: 22, ry: 5.5, fill: C.meat }),
      Svg.Circle.props({ cx: 24, cy: 28, r: 2.4, fill: C.carrot }),
      Svg.Circle.props({ cx: 38, cy: 27, r: 2.4, fill: C.carrot }),
      Svg.Circle.props({ cx: 31, cy: 29.5, r: 2, fill: C.meatDark }),
      Svg.Path.props({
        d: "M22 20c1-3-1-4 0-6M32 19c1-3-1-4 0-6M42 20c1-3-1-4 0-6",
        fill: "none",
        stroke: C.rim,
        strokeWidth: 1.6,
        strokeLinecap: "round",
      }),
    ],
    toast: [
      plate,
      Svg.Path.props({
        d: "M20 42V28a8 7 0 0 1 4-12h16a8 7 0 0 1 4 12v14z",
        fill: C.bread,
      }),
      Svg.Path.props({
        d: "M23 40V29a6 5 0 0 1 3-10h12a6 5 0 0 1 3 10v11z",
        fill: "#F4DDB0",
      }),
      Svg.Ellipse.props({ cx: 32, cy: 31, rx: 7, ry: 5, fill: "#9CC46B" }),
      Svg.Circle.props({ cx: 32, cy: 31, r: 2, fill: C.meatDark }),
    ],
    veggies: [
      plate,
      Svg.Rect.props({
        x: 16,
        y: 32,
        width: 14,
        height: 4,
        rx: 2,
        fill: C.carrot,
        rotate: [-18, 23, 34],
      }),
      Svg.Rect.props({
        x: 18,
        y: 37,
        width: 14,
        height: 4,
        rx: 2,
        fill: C.carrot,
        rotate: [-8, 25, 39],
      }),
      Svg.Circle.props({ cx: 38, cy: 32, r: 5, fill: C.leaf }),
      Svg.Circle.props({ cx: 43, cy: 35, r: 4, fill: C.green }),
      Svg.Rect.props({
        x: 37,
        y: 35,
        width: 3,
        height: 6,
        rx: 1.5,
        fill: "#9CC46B",
      }),
      Svg.Circle.props({ cx: 34, cy: 41, r: 3, fill: C.tomato }),
    ],
    wrap: [
      plate,
      Svg.Rect.props({
        x: 14,
        y: 29,
        width: 32,
        height: 13,
        rx: 6.5,
        fill: "#EBC98E",
        rotate: [-12, 30, 35],
      }),
      Svg.Ellipse.props({
        cx: 45,
        cy: 30,
        rx: 5,
        ry: 7,
        fill: "#EBC98E",
        rotate: [-12, 45, 30],
      }),
      Svg.Circle.props({ cx: 44, cy: 28, r: 2, fill: C.green }),
      Svg.Circle.props({ cx: 46.5, cy: 31, r: 1.8, fill: C.tomato }),
      Svg.Circle.props({ cx: 43.5, cy: 32, r: 1.6, fill: C.meat }),
    ],
  };

/**
 * A dish drawn when it has no photo, chosen from its title: an idea, a plan, a
 * box, or a meal written down in words.
 */
export const DishArt = <Msg>(
  h: Look<Msg>,
  {
    mealType,
    radius,
    size,
    title,
  }: {
    readonly title: string;
    readonly mealType?: MealType | undefined;
    readonly size: number;
    readonly radius: number;
  }
) =>
  h.view
    .style({
      alignItems: "center",
      backgroundColor: theme(h.reads.app.scheme).color.surface,
      borderRadius: radius,
      height: size,
      justifyContent: "center",
      width: size,
    })
    .children(
      Svg.Svg({
        height: size * 0.92,
        viewBox: [4, 8, 56, 56],
        width: size * 0.92,
      })
        .props({
          accessibilityElementsHidden: true,
          importantForAccessibility: "no-hide-descendants",
        })
        .children(...ART[dishVisual(title, mealType)])
    );
