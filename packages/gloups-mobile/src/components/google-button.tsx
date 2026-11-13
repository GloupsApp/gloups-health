import { useTranslation } from "react-i18next";
import { ActivityIndicator, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";
// Sets up the i18next instance useTranslation reads, even where this button renders alone.
import "@/i18n";

/**
 * Google's colours for its sign-in button, as its branding guidelines set
 * them: a white button on a light screen, a near-black one on a dark screen.
 */
const GOOGLE = {
  dark: { fill: "#131314", ink: "#E3E3E3", stroke: "#8E918F" },
  light: { fill: "#FFFFFF", ink: "#1F1F1F", stroke: "#747775" },
} as const;

/** Google's "G", in its four colours. It is never redrawn, recoloured or put on its own background. */
export function GoogleMark({ size }: { size: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}

/**
 * "Continuer avec Google", the way Google asks for it: its mark on the left of
 * its own words, on its own colours. It takes the Apple button's height and
 * shape so the two read as a pair.
 */
export function GoogleButton({
  onPress,
  loading = false,
  disabled = false,
}: {
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const colors = GOOGLE[theme.mode === "dark" ? "dark" : "light"];

  return (
    <Tap
      onPress={onPress}
      disabled={disabled || loading}
      dim={!loading}
      accessibilityLabel={t("account.google.continue")}
      accessibilityState={{ busy: loading, disabled: disabled || loading }}
      style={{
        alignItems: "center",
        backgroundColor: colors.fill,
        borderColor: colors.stroke,
        borderRadius: 25,
        borderWidth: 1,
        height: 50,
        justifyContent: "center",
      }}
    >
      {loading ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
          <GoogleMark size={20} />
          <Text
            maxFontSizeMultiplier={1.3}
            style={{
              color: colors.ink,
              fontSize: 17,
              fontWeight: "500",
              lineHeight: 22,
            }}
          >
            {t("account.google.continue")}
          </Text>
        </View>
      )}
    </Tap>
  );
}
