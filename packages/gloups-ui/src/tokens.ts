/**
 * Every colour, corner, gap and spring Gloups draws with. The app and the
 * landing page import what they need; `bun run themes` writes the web's CSS.
 *
 * Colours are `#rrggbb` or `#rrggbbaa`, which CSS and native styles both read.
 *
 * `brand` comes from the Gloups design file: GloupsApp/gloups,
 * design/colors.ts, revision c7892216d1f97a138d4f9b2249f987742489be74.
 */

/** The brand colours the web and the landing page draw from. */
export const brand = {
  charcoal: "#1f2025",
  cloudCard: "#ebf0f8",
  heroSky: "#d2e5ff",
  ink: "#222326",
  metricBlue: "#415eee",
  mist: "#f6f7fb",
  paperWarm: "#fff9ee",
  paperWhite: "#ffffff",
  recoveryGreen: "#31ce01",
  signalGold: "#ffca00",
  sleepLilac: "#b9a6ff",
} as const;

/** my.gloups.app. */
export const web = {
  dark: {
    accent: "#282c39",
    background: "#16171c",
    border: "#3a3e4b",
    card: "#22242c",
    danger: "#ffb4aa",
    focus: "#91a5ff",
    ink: "#f7f8fc",
    muted: "#aeb3c1",
    onPrimary: "#16171c",
    page: "#16171c",
    pageFrom: `${brand.heroSky}0a`,
    pageTo: `${brand.paperWarm}08`,
    primary: "#f2f4fa",
  },
  light: {
    accent: brand.cloudCard,
    background: brand.paperWhite,
    border: "#e1e5ef",
    card: brand.paperWhite,
    danger: "#b32635",
    focus: brand.metricBlue,
    ink: brand.ink,
    muted: "#626773",
    onPrimary: brand.paperWhite,
    page: brand.heroSky,
    pageFrom: brand.heroSky,
    pageTo: brand.paperWarm,
    primary: brand.charcoal,
  },
} as const;

/**
 * The app. Each `*Text` reads on background, card and surface. Text on a score's
 * fill is `onBand` over `positive` and `accent`, and `onDanger` over `danger`.
 */
export const app = {
  dark: {
    accent: "#ff9a57",
    accentText: "#ffb27f",
    background: "#17110d",
    carb: "#f5be55",
    carbText: "#f5be55",
    card: "#241a14",
    danger: "#ff6961",
    fat: "#3cc4a8",
    fatText: "#3cc4a8",
    fiber: "#a88bf0",
    fiberText: "#a88bf0",
    ink: "#fbf4ea",
    inkOnSurface: "#ede3d8",
    inkSecondary: "#b3a497",
    inkTertiary: "#b3a497",
    line: "#3d3027",
    onBand: "#17110d",
    onDanger: "#17110d",
    onPrimary: "#ffffff",
    positive: "#30d158",
    positiveSoft: "#13291a",
    positiveText: "#30d158",
    primaryFill: "#b85a1b",
    protein: "#5b95ff",
    proteinText: "#5b95ff",
    surface: "#33271f",
    track: "#43352b",
  },
  light: {
    accent: "#e07a35",
    accentText: "#a44e16",
    background: "#f5f0e8",
    carb: "#e8a93a",
    carbText: "#8a5a00",
    card: "#fffdfa",
    danger: "#c4000f",
    fat: "#2ba88f",
    fatText: "#14735f",
    fiber: "#8e6ce0",
    fiberText: "#6a45c4",
    ink: "#2a2019",
    inkOnSurface: "#4a3d33",
    inkSecondary: "#6b5e52",
    inkTertiary: "#6b5e52",
    line: "#e6dccd",
    onBand: "#2a2019",
    onDanger: "#ffffff",
    onPrimary: "#ffffff",
    positive: "#34c759",
    positiveSoft: "#e2f5e7",
    positiveText: "#1b7331",
    primaryFill: "#b85a1b",
    protein: "#3a7bf2",
    proteinText: "#1f5fcc",
    surface: "#eee6da",
    track: "#eae1d4",
  },
} as const;

/** The camera, scanner and photo viewer stay dark whatever the system mode. */
export const overlay = {
  backdrop: "#00000059",
  camera: "#000000",
  card: "#fffffff7",
  /** The fill of dark glass where glass is off: white content stays readable over any picture. */
  glass: "#0000008c",
  ink: "#0b0b0c",
  inkDim: "#636366",
  onGlass: "#ffffff",
  onGlassDim: "#ffffffb8",
  scrim: "#00000080",
} as const;

/** The calorie ring's card, warm and dark in either mode, so it has one set. */
export const ring = {
  alcohol: "#d98ba8",
  arcEnd: "#eb7f3f",
  arcStart: "#ffc266",
  cardDeep: "#2b211a",
  cardTop: "#5a3a22",
  ink: "#f6ede1",
  inkDim: "#f6ede1b3",
  /** The movement ring's second lap, a green apart from `positive`. */
  lap: "#a6f0b8",
  line: "#f6ede124",
  /** Past the day's spending. */
  over: "#ff7a6b",
  positive: app.dark.positive,
  shadow: "#3c1e0a",
} as const;

/** The app's corners, in points. */
export const radius = {
  card: 26,
  control: 999,
  pill: 999,
  sheet: 34,
  tile: 12,
} as const;

/** The app's gaps, in points. */
export const space = {
  lg: 16,
  md: 12,
  screen: 16,
  sm: 8,
  xl: 22,
  xs: 4,
  xxl: 32,
  xxs: 2,
} as const;

/** The app's springs: how long one takes to settle, in milliseconds, and how little it bounces. */
export const motion = {
  /** The ring, the macro bars and every figure. */
  figure: { damping: 0.9, duration: 900 },
  /** A finger going down and coming back up. */
  press: { damping: 0.7, duration: 220 },
  /** Whatever arrives: cards, sheets, result lines. */
  settle: { damping: 0.8, duration: 520 },
} as const;
