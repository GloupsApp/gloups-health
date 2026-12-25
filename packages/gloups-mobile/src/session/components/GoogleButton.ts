import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Arr from "effect/Array";

import { t } from "#i18n/index";
import { Tap, type TapOptions } from "#kit/Tap";
import type { Look } from "#kit/theme";
import * as Svg from "#native/Svg";

/**
 * Google's colours for its button, as its branding guidelines set them: white
 * on a light screen, near black on a dark one.
 */
const GOOGLE = {
  dark: { fill: "#131314", ink: "#E3E3E3", stroke: "#8E918F" },
  light: { fill: "#FFFFFF", ink: "#1F1F1F", stroke: "#747775" },
} as const;

/** Google's "G", never redrawn, recoloured or put on a ground of ours. */
const MARK = [
  {
    d: "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z",
    fill: "#EA4335",
  },
  {
    d: "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z",
    fill: "#4285F4",
  },
  {
    d: "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z",
    fill: "#FBBC05",
  },
  {
    d: "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z",
    fill: "#34A853",
  },
];

/** "Continue with Google", as Google asks for it. It pairs with Apple's button. */
export const GoogleButton = <Msg>(
  h: Look<Msg>,
  {
    disabled,
    loading,
    onPress,
  }: Pick<TapOptions<Msg>, "onPress"> & {
    readonly disabled: boolean;
    readonly loading: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const colors = GOOGLE[scheme];
  const label = t(language, "account.google.continue");

  return Tap(h, {
    dim: !loading,
    disabled: disabled || loading,
    id: "google",
    onPress,
    state: { busy: loading },
  })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      backgroundColor: colors.fill,
      borderColor: colors.stroke,
      borderRadius: 25,
      borderWidth: 1,
      height: 50,
      justifyContent: "center",
    })
    .children(
      loading
        ? ActivityIndicator(h, { props: { color: colors.ink } })
        : h.view
            .style({ alignItems: "center", flexDirection: "row", gap: 10 })
            .children(
              Svg.Svg({ height: 20, viewBox: [0, 0, 48, 48], width: 20 })
                .props({
                  accessibilityElementsHidden: true,
                  importantForAccessibility: "no-hide-descendants",
                })
                .children(
                  ...Arr.map(MARK, (path) =>
                    Svg.Path.key(path.fill).props(path)
                  )
                ),
              h.text
                .prop("maxFontSizeMultiplier", 1.3)
                .style({
                  color: colors.ink,
                  fontSize: 17,
                  fontWeight: "500",
                  lineHeight: 22,
                })
                .children(label)
            )
    );
};
