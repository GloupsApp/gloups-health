import type { TextStyle } from 'react-native';

export interface Theme {
  mode: 'light' | 'dark';
  color: {
    background: string;
    card: string;
    surface: string;
    line: string;
    track: string;
    ink: string;
    inkSecondary: string;
    inkTertiary: string;
    inkOnSurface: string;
    accentText: string;
    accent: string;
    primaryFill: string;
    danger: string;
    protein: string;
    carb: string;
    fat: string;
    fiber: string;
    /** Macro colours dark enough for text on card and surface. */
    proteinText: string;
    carbText: string;
    fatText: string;
    fiberText: string;
    positive: string;
    positiveSoft: string;
    positiveText: string;
    onPrimary: string;
    /** Text on a macro or score fill (positive, carb, protein). */
    onBand: string;
  };
  overlay: typeof overlay;
  radius: typeof radius;
  space: typeof space;
  text: typeof text;
  font: typeof font;
}

/** System font weights: spread into a style, `{ ...theme.font.bodyHeavy, fontSize: 15 }`. */
const font = {
  display: { fontWeight: '600' },
  displayHeavy: { fontWeight: '700' },
  body: { fontWeight: '400' },
  bodyBold: { fontWeight: '500' },
  bodyHeavy: { fontWeight: '600' },
  /** SF Pro Rounded, for figures. */
  rounded: { fontFamily: 'ui-rounded', fontWeight: '700' },
} satisfies Record<string, TextStyle>;

const radius = { card: 26, tile: 12, control: 999, sheet: 34, pill: 999 };

const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 22, xxl: 32, screen: 16 };

/** Font, size and line height that go together, on the iOS text styles. Colour stays with the caller. */
const text = {
  title: { ...font.displayHeavy, fontSize: 34, lineHeight: 41 },
  heading: { ...font.displayHeavy, fontSize: 22, lineHeight: 28 },
  figureLarge: { ...font.rounded, fontSize: 34, lineHeight: 41 },
  figure: { ...font.rounded, fontWeight: '600', fontSize: 20, lineHeight: 25 },
  button: { ...font.display, fontSize: 17, lineHeight: 22 },
  body: { ...font.body, fontSize: 17, lineHeight: 22 },
  bodyStrong: { ...font.display, fontSize: 17, lineHeight: 22 },
  label: { ...font.display, fontSize: 15, lineHeight: 20 },
  caption: { ...font.body, fontSize: 13, lineHeight: 18 },
  meta: { ...font.display, fontSize: 13, lineHeight: 18 },
  eyebrow: { ...font.display, fontSize: 13, lineHeight: 18, letterSpacing: 0.5, textTransform: 'uppercase' },
} satisfies Record<string, TextStyle>;

/** The camera, scanner and photo viewer stay dark whatever the system mode. */
const overlay = {
  scrim: 'rgba(0, 0, 0, 0.5)',
  backdrop: 'rgba(0, 0, 0, 0.35)',
  camera: '#000000',
  card: 'rgba(255, 255, 255, 0.97)',
  ink: '#0B0B0C',
  inkDim: '#636366',
  /** The fill of dark glass where glass is off: white content stays readable over any picture. */
  glass: 'rgba(0, 0, 0, 0.55)',
  onGlass: '#FFFFFF',
  onGlassDim: 'rgba(255, 255, 255, 0.72)',
};

export const lightTheme: Theme = {
  mode: 'light',
  color: {
    background: '#F2F2F7',
    card: '#FFFFFF',
    surface: '#E9E9EF',
    line: '#DCDCE1',
    track: '#E5E5EA',
    ink: '#0B0B0C',
    inkSecondary: '#636366',
    inkTertiary: '#636366',
    inkOnSurface: '#3C3C43',
    accentText: '#AD5418',
    accent: '#E07A35',
    primaryFill: '#B85A1B',
    danger: '#C4000F',
    protein: '#3A7BF2',
    carb: '#E8A93A',
    fat: '#2BA88F',
    fiber: '#8E6CE0',
    proteinText: '#1F5FCC',
    carbText: '#8A5A00',
    fatText: '#14735F',
    fiberText: '#6A45C4',
    positive: '#34C759',
    positiveSoft: '#E2F5E7',
    positiveText: '#1B7331',
    onPrimary: '#FFFFFF',
    onBand: '#0B0B0C',
  },
  overlay,
  radius,
  space,
  text,
  font,
};

export const darkTheme: Theme = {
  mode: 'dark',
  color: {
    background: '#000000',
    card: '#1C1C1E',
    surface: '#2C2C2E',
    line: '#38383A',
    track: '#3A3A3C',
    ink: '#FFFFFF',
    inkSecondary: '#98989F',
    inkTertiary: '#98989F',
    inkOnSurface: '#EBEBF5',
    accentText: '#FFB27F',
    accent: '#FF9A57',
    primaryFill: '#B85A1B',
    danger: '#FF6961',
    protein: '#5B95FF',
    carb: '#F5BE55',
    fat: '#3CC4A8',
    fiber: '#A88BF0',
    proteinText: '#5B95FF',
    carbText: '#F5BE55',
    fatText: '#3CC4A8',
    fiberText: '#A88BF0',
    positive: '#30D158',
    positiveSoft: '#0E2915',
    positiveText: '#30D158',
    onPrimary: '#FFFFFF',
    onBand: '#000000',
  },
  overlay,
  radius,
  space,
  text,
  font,
};
