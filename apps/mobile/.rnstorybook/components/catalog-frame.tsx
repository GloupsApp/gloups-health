import {
  buttonThemes,
  gloupsCardThemes,
  gloupsPageThemes,
  gloupsThemes,
} from "@gloups/ui";
import type { Decorator } from "@storybook/react-native";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { useGlobals } from "storybook/preview-api";

import { CatalogThemeContext } from "../catalog-theme";
import { PageGradient } from "./page-gradient";

const appearanceOptions = [
  { label: "System", value: "system" },
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
] as const;

type CatalogAppearance = "system" | "light" | "dark";

const getAppearancePreference = (value: CatalogAppearance | undefined) => {
  if (value === "light" || value === "dark") {
    return value;
  }

  return "system";
};

const styles = StyleSheet.create({
  appearance: { flexDirection: "row", gap: 4, marginTop: 20 },
  appearanceOption: {
    alignItems: "center",
    borderRadius: 12,
    flex: 1,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 10,
  },
  appearanceText: { fontSize: 13, fontWeight: "600" },
  brand: { fontSize: 12, fontWeight: "700", letterSpacing: 2 },
  canvas: { flex: 1 },
  content: { flexGrow: 1, padding: 24, paddingBottom: 40 },
  description: {
    fontSize: 16,
    lineHeight: 24,
    marginBottom: 24,
    marginTop: 10,
  },
  heading: {
    fontSize: 32,
    fontWeight: "600",
    letterSpacing: -0.8,
    marginTop: 12,
  },
  location: { fontSize: 13, lineHeight: 20, marginTop: 28 },
  specimen: { borderRadius: 24, gap: 24, padding: 24, width: "100%" },
  stage: { alignSelf: "center", maxWidth: 640, width: "100%" },
  storyName: { fontSize: 13, fontWeight: "600", marginBottom: 18 },
});

export const WithCatalogFrame: Decorator = (Story, context) => {
  const [globals, updateGlobals] = useGlobals();
  const systemScheme = useColorScheme();
  const mode = getAppearancePreference(globals["colorScheme"]);

  const scheme =
    mode === "light" || mode === "dark" ? mode : (systemScheme ?? "light");

  const palette = gloupsThemes[scheme];
  const page = gloupsPageThemes[scheme];
  const card = gloupsCardThemes[scheme];
  const path = context.title.split("/");
  const isWelcome = context.title === "Welcome";
  const heading = isWelcome ? context.name : path.at(-1);
  const description = context.parameters["catalogDescription"];

  return (
    <CatalogThemeContext value={{ colorScheme: scheme, palette }}>
      <View style={[styles.canvas, { backgroundColor: page.background }]}>
        <PageGradient colorScheme={scheme} style={StyleSheet.absoluteFill} />
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          style={styles.canvas}
        >
          <View style={styles.stage}>
            <Text style={[styles.brand, { color: palette.ink }]}>GLOUPS</Text>
            <View
              accessibilityLabel="Preview appearance"
              accessibilityRole="radiogroup"
              style={styles.appearance}
            >
              {appearanceOptions.map(({ label, value }) => {
                const selected = mode === value;

                return (
                  <Pressable
                    key={value}
                    accessibilityLabel={`${value} appearance`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    aria-checked={selected}
                    onPress={() => updateGlobals({ colorScheme: value })}
                    style={[
                      styles.appearanceOption,
                      {
                        backgroundColor: selected
                          ? palette.accent
                          : palette.accentSurface,
                      },
                    ]}
                    testID={`storybook-theme-${value}`}
                  >
                    <Text
                      style={[
                        styles.appearanceText,
                        {
                          color: selected
                            ? buttonThemes[scheme].onPrimary
                            : palette.ink,
                        },
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.location, { color: palette.ink }]}>
              {isWelcome ? "Welcome" : path.slice(0, -1).join(" / ")}
            </Text>
            <Text
              accessibilityRole="header"
              style={[styles.heading, { color: palette.ink }]}
            >
              {heading}
            </Text>
            {description !== undefined && (
              <Text style={[styles.description, { color: palette.ink }]}>
                {description}
              </Text>
            )}
            <View
              style={[styles.specimen, { backgroundColor: card.background }]}
            >
              {!isWelcome && (
                <Text style={[styles.storyName, { color: palette.protein }]}>
                  {context.name}
                </Text>
              )}
              <Story args={{ ...context.args, colorScheme: scheme }} />
            </View>
          </View>
        </ScrollView>
      </View>
    </CatalogThemeContext>
  );
};
