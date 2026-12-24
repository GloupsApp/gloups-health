import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import * as Svg from "#native/Svg";

interface Glyph {
  readonly d: string;
  readonly area?: string;
  readonly cut?: string;
}

/**
 * The house set on a 24 grid. `d` is the outline, `area` the region tinted at
 * 22% (solid when filled), `cut` the details drawn over the area and knocked
 * out of it when filled; a cut must stay inside its area.
 */
const GLYPHS = {
  back: { d: "M15 5.5 8.5 12l6.5 6.5" },
  barcode: {
    area: "M8.5 7.5h7A1.5 1.5 0 0 1 17 9v6a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15V9a1.5 1.5 0 0 1 1.5-1.5z",
    cut: "M9.5 10v4M12 10v4M14.5 10v4",
    d: "M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16",
  },
  bell: {
    area: "M5.5 17.5h13l-1.2-1.8a3 3 0 0 1-.5-1.7v-3.5a4.8 4.8 0 0 0-9.6 0V14a3 3 0 0 1-.5 1.7z",
    d: "M5.5 17.5h13l-1.2-1.8a3 3 0 0 1-.5-1.7v-3.5a4.8 4.8 0 0 0-9.6 0V14a3 3 0 0 1-.5 1.7zM10 20.5a2.2 2.2 0 0 0 4 0M12 4v1.7",
  },
  book: {
    area: "M6.5 4H17a1.5 1.5 0 0 1 1.5 1.5V15H7.5A2.5 2.5 0 0 0 5 17.5v-12A1.5 1.5 0 0 1 6.5 4z",
    cut: "M9.5 8h5",
    d: "M6.5 4H17a1.5 1.5 0 0 1 1.5 1.5V20H7.5A2.5 2.5 0 0 1 5 17.5v-12A1.5 1.5 0 0 1 6.5 4zM5 17.5A2.5 2.5 0 0 1 7.5 15h11",
  },
  bowl: {
    area: "M3.5 11h17c0 4.1-3.4 7.5-7.5 7.5h-2c-4.1 0-7.5-3.4-7.5-7.5z",
    d: "M3.5 11h17c0 4.1-3.4 7.5-7.5 7.5h-2c-4.1 0-7.5-3.4-7.5-7.5zM9.5 20.5h5M10 8c-.8-.8-.8-1.6 0-2.4s.8-1.6 0-2.4M14 8c-.8-.8-.8-1.6 0-2.4s.8-1.6 0-2.4",
  },
  box: {
    area: "M5 4h14a1.5 1.5 0 0 1 1.5 1.5V9h-17V5.5A1.5 1.5 0 0 1 5 4z",
    d: "M5 4h14a1.5 1.5 0 0 1 1.5 1.5V9h-17V5.5A1.5 1.5 0 0 1 5 4zM4.5 9v8.5A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5V9M10 13h4",
  },
  calendar: {
    area: "M4.5 10V7.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2V10z",
    d: "M6.5 5.5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2zM4.5 10h15M8.5 3.5v3.5M15.5 3.5v3.5M8.5 14h.01M12 14h.01M15.5 14h.01",
  },
  camera: {
    area: "M4 9a2 2 0 0 1 2-2h1.5l1.6-2.2a1.5 1.5 0 0 1 1.2-.8h3.4a1.5 1.5 0 0 1 1.2.8L16.5 7H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
    cut: "M15.2 12.8a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0z",
    d: "M4 9a2 2 0 0 1 2-2h1.5l1.6-2.2a1.5 1.5 0 0 1 1.2-.8h3.4a1.5 1.5 0 0 1 1.2.8L16.5 7H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
  },
  cart: {
    area: "M3.5 9.5h17l-1.6 8.3a2 2 0 0 1-2 1.7H7.1a2 2 0 0 1-2-1.7z",
    cut: "M9 13v3M12 13v3M15 13v3",
    d: "M3.5 9.5h17l-1.6 8.3a2 2 0 0 1-2 1.7H7.1a2 2 0 0 1-2-1.7zM8 9.5 10.5 4.5M16 9.5l-2.5-5",
  },
  check: { d: "M5 12.5l4.5 4.5L19 7.5" },
  chevron: { d: "M9 5.5l6.5 6.5L9 18.5" },
  chevronDown: { d: "M5.5 9l6.5 6.5L18.5 9" },
  clock: {
    area: "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z",
    cut: "M12 7.5V12l3 2",
    d: "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z",
  },
  close: { d: "M6.5 6.5l11 11M17.5 6.5l-11 11" },
  crown: {
    area: "M5.5 15.5 4 7.5l4.5 3.5L12 5l3.5 6L20 7.5l-1.5 8z",
    d: "M5 19h14M5.5 15.5 4 7.5l4.5 3.5L12 5l3.5 6L20 7.5l-1.5 8z",
  },
  curve: {
    area: "M5 16.5c3.5 0 4-5.5 8-5.5 3 0 4.5-2.5 7-5V20H5z",
    d: "M4 4v15a1 1 0 0 0 1 1h15M5 16.5c3.5 0 4-5.5 8-5.5 3 0 4.5-2.5 7-5",
  },
  download: {
    d: "M12 4v10.5M8 10.5l4 4 4-4M4.5 16v1.5A2.5 2.5 0 0 0 7 20h10a2.5 2.5 0 0 0 2.5-2.5V16",
  },
  equal: { d: "M5.5 9.5h13M5.5 14.5h13" },
  exclamation: { d: "M12 5v9.5M12 19h.01" },
  external: {
    d: "M10 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M14 4.5h5.5V10M19.5 4.5 11 13",
  },
  eyeSlash: {
    area: "M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    d: "M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6zM14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM4.5 4.5l15 15",
  },
  forkKnife: {
    area: "M17 3.5c-2 1-3.2 3.5-3.2 6.5v4H17z",
    d: "M6.5 3.5v5a2 2 0 0 0 4 0v-5M8.5 3.5v17M17 20.5v-17c-2 1-3.2 3.5-3.2 6.5v4H17",
  },
  fridge: {
    area: "M5.5 10.5V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v5.5z",
    cut: "M9 6v1.5",
    d: "M7.5 3h9a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5.5 10.5h13M9 13.5v3",
  },
  globe: {
    area: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z",
    cut: "M4 12h16M12 4c-2.2 2.2-3.2 5-3.2 8s1 5.8 3.2 8M12 4c2.2 2.2 3.2 5 3.2 8s-1 5.8-3.2 8",
    d: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z",
  },
  heart: {
    area: "M12 19.5s-7.5-4.3-7.5-9.6A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.3c0 5.3-7.5 9.6-7.5 9.6z",
    d: "M12 19.5s-7.5-4.3-7.5-9.6A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.3c0 5.3-7.5 9.6-7.5 9.6z",
  },
  hourglass: {
    area: "M8.5 20.5c0-2 1.5-3.5 3.5-3.5s3.5 1.5 3.5 3.5z",
    d: "M6.5 3.5h11M6.5 20.5h11M8 3.5v2.2a4 4 0 0 0 1.8 3.3L12 10.5l-2.2 1.5A4 4 0 0 0 8 15.3v5.2M16 3.5v2.2A4 4 0 0 1 14.2 9L12 10.5l2.2 1.5a4 4 0 0 1 1.8 3.3v5.2",
  },
  info: {
    area: "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z",
    cut: "M12 11.5v4.5M12 8h.01",
    d: "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z",
  },
  key: {
    area: "M12.5 8a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z",
    cut: "M7 7h.01",
    d: "M12.5 8a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM11.2 11.2l8.3 8.3M16.5 16.5l2-2M14 14l1.8-1.8",
  },
  keyboard: {
    area: "M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
    cut: "M7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M8.5 14h7",
    d: "M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
  },
  list: {
    d: "M11 6.5h8.5M11 12h8.5M11 17.5h8.5M4.5 6.5 6 8l2.5-3M5.5 12h1M5.5 17.5h1",
  },
  minus: { d: "M5 12h14" },
  more: {
    d: "M5 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0M17 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  },
  offline: {
    d: "M5 9.5a10.5 10.5 0 0 1 14 0M8 13a6 6 0 0 1 8 0M12 17h.01M4.5 4.5l15 15",
  },
  package: {
    area: "M12 3.5l7.5 3.8L12 11 4.5 7.3z",
    d: "M12 3.5l7.5 3.8v9.4L12 20.5l-7.5-3.8V7.3zM4.5 7.3 12 11l7.5-3.7M12 11v9.5",
  },
  pan: {
    area: "M3 11.5h13.5V14a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z",
    d: "M3 11.5h13.5V14a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16.5 13.5l4-1.5M9.8 8.5c-.8-.8-.8-1.6 0-2.4s.8-1.6 0-2.4",
  },
  pencil: {
    area: "M5 15.3 15.6 4.7a2 2 0 0 1 2.8 0l.9.9a2 2 0 0 1 0 2.8L8.7 19l-4.2.5z",
    d: "M5 15.3 15.6 4.7a2 2 0 0 1 2.8 0l.9.9a2 2 0 0 1 0 2.8L8.7 19l-4.2.5zM13.5 6.8l3.7 3.7",
  },
  person: {
    area: "M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM5.5 19c0-3 2.9-5 6.5-5s6.5 2 6.5 5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z",
    d: "M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM5.5 19c0-3 2.9-5 6.5-5s6.5 2 6.5 5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z",
  },
  photo: {
    area: "M4 16l4.4-4.4a1.5 1.5 0 0 1 2.1 0l3 3 1.4-1.4a1.5 1.5 0 0 1 2.1 0L20 16.2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
    d: "M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4.5 15.5l3.9-3.9a1.5 1.5 0 0 1 2.1 0l3 3 1.4-1.4a1.5 1.5 0 0 1 2.1 0l2.5 2.5M16.5 8.8a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0z",
  },
  plus: { d: "M12 5v14M5 12h14" },
  retake: { d: "M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 8.9M4.5 4.5v4.4h4.4" },
  scale: {
    area: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z",
    cut: "M8.3 10.5a5 5 0 0 1 7.4 0M12 11l1.3-2",
    d: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z",
  },
  search: {
    area: "M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z",
    cut: "M8 9.8A2.8 2.8 0 0 1 9.8 8",
    d: "M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15 15l4.5 4.5",
  },
  share: {
    area: "M7 10.5h10a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5.5a2 2 0 0 1 2-2z",
    d: "M12 3.5v10M8.5 7 12 3.5 15.5 7M9 10.5H7a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5.5a2 2 0 0 0-2-2h-2",
  },
  sliders: {
    area: "M17.5 7.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM11.5 16.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    d: "M4 7.5h8.5M18.5 7.5H20M4 16.5h1.5M11.5 16.5H20M17.5 7.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM11.5 16.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
  },
  snowflake: {
    d: "M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M14.3 4.4 12 6.5 9.7 4.4M6.57 6.21l.67 3.04-2.97.94M4.27 13.81l2.97.94-.67 3.04M9.7 19.6l2.3-2.1 2.3 2.1M17.43 17.79l-.67-3.04 2.97-.94M19.73 10.19l-2.97-.94.67-3.04",
  },
  sparkles: {
    area: "M11 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5zM18 14.5c.3 1.5 1 2.2 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.3 2.2-1 2.5-2.5z",
    d: "M11 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5zM18 14.5c.3 1.5 1 2.2 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.3 2.2-1 2.5-2.5zM6 19.5h.01",
  },
  split: {
    area: "M12 4.5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h6z",
    d: "M6 4.5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM12 4.5v15",
  },
  star: {
    area: "M12 3.8l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.2l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z",
    d: "M12 3.8l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.2l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z",
  },
  timer: {
    area: "M19 13.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0z",
    cut: "M12 10v3.5l2 1.5",
    d: "M19 13.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM10 3h4M12 3v3.5M18 6.5l1.2-1.2",
  },
  trash: {
    area: "M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7z",
    cut: "M10.5 11v5M13.5 11v5",
    d: "M4.5 7h15M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7",
  },
  trendDown: {
    d: "M4 7.5l5 5 3.5-3.5 7.5 7.5M15.5 16.5H20V12",
  },
  trendUp: {
    d: "M4 16.5l5-5 3.5 3.5L20 7.5M15.5 7.5H20V12",
  },
  warning: {
    area: "M10.3 4.9a2 2 0 0 1 3.4 0l7 12.1A2 2 0 0 1 19 20H5a2 2 0 0 1-1.7-3z",
    cut: "M12 10v3.5M12 16.5h.01",
    d: "M10.3 4.9a2 2 0 0 1 3.4 0l7 12.1A2 2 0 0 1 19 20H5a2 2 0 0 1-1.7-3z",
  },
} as const satisfies Readonly<Record<string, Glyph>>;

const STROKE = { bold: 2.5, light: 1.6, regular: 2, semibold: 2.2 };

export const IconName = Schema.Literals(Struct.keys(GLYPHS));
export type IconName = typeof IconName.Type;

const whole = { height: 24, width: 24, x: 0, y: 0 };

/** One of the app's icons, which a screen reader leaves to the words beside it. */
export const Icon = ({
  color,
  name,
  size = 22,
  solid = false,
  weight = "regular",
}: {
  readonly name: IconName;
  readonly color: string;
  readonly size?: number | undefined;
  readonly weight?: keyof typeof STROKE | undefined;
  /** Fills its area with the colour, and cuts its details out of it. */
  readonly solid?: boolean | undefined;
}) => {
  const { area, cut, d }: Glyph = GLYPHS[name];
  const lines = Svg.G.props({
    fill: "none",
    stroke: color,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: STROKE[weight],
  });
  const tint =
    area !== undefined &&
    Svg.Path.props({
      d: area,
      fill: color,
      fillOpacity: solid ? 1 : 0.22,
      stroke: "none",
    });
  const outline = Svg.Path.props({ d });
  const details = cut !== undefined && Svg.Path.props({ d: cut });

  return Svg.Svg({ height: size, viewBox: [0, 0, 24, 24], width: size })
    .props({
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants",
    })
    .children(
      solid && cut !== undefined
        ? [
            // An id is only known to the drawing that holds it.
            Svg.Defs.children(
              Svg.Mask.props({ ...whole, id: "cut" }).children(
                Svg.Rect.props({ ...whole, fill: "#fff" }),
                lines.props({ fill: "#000", stroke: "#000" }).children(details)
              )
            ),
            Svg.G.props({ mask: "url(#cut)" }).children(
              lines.children(tint, outline)
            ),
          ]
        : lines.children(tint, outline, details)
    );
};
