import type * as Native from "@effect/ui-native/Native";
import { app, overlay, radius, space } from "@gloups/ui/tokens";

import type { Scheme, Surroundings } from "#ambient/components/Ambient";

import { font, text } from "./typography.ts";

/** A colour of the app, by the part it plays. */
export type Tone = keyof typeof app.light;

export interface Theme {
  readonly color: Readonly<Record<Tone, string>>;
  readonly overlay: typeof overlay;
  readonly radius: typeof radius;
  readonly space: typeof space;
  readonly font: typeof font;
  readonly text: typeof text;
}

const shared = { font, overlay, radius, space, text };

const themes: Readonly<Record<Scheme, Theme>> = {
  dark: { ...shared, color: app.dark },
  light: { ...shared, color: app.light },
};

export const theme = (scheme: Scheme): Theme => themes[scheme];

/** The `h` of a component that reads `Ambient` as `app`, as the kit needs. */
export type Look<Msg> = Native.H<Msg> & {
  readonly reads: { readonly app: Surroundings };
};
