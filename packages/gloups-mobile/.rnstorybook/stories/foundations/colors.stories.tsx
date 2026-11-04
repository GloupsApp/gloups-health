import { gloupsColors, gloupsGradients, gloupsThemes } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet, Text, View } from "react-native";

import { useCatalogTheme } from "../../catalog-theme";
import { Guide } from "../../components/guide";
import { PageGradient } from "../../components/page-gradient";

const styles = StyleSheet.create({
  code: { fontSize: 12, lineHeight: 20 },
  gradient: { borderRadius: 18, height: 180 },
  label: { fontSize: 15, fontWeight: "600", lineHeight: 23 },
  list: { borderRadius: 18, gap: 20, padding: 16 },
  name: { flex: 1, gap: 4 },
  page: { gap: 24 },
  row: { alignItems: "center", flexDirection: "row", gap: 14 },
  swatch: { borderRadius: 12, borderWidth: 1, height: 48, width: 56 },
});

const ColorTokens = ({
  kind = "brand",
}: {
  kind?: "brand" | "light" | "dark";
}) => {
  const { palette } = useCatalogTheme();
  const theme = kind === "brand" ? palette : gloupsThemes[kind];
  const tokens = kind === "brand" ? gloupsColors : gloupsThemes[kind];

  return (
    <View style={styles.page}>
      <View style={[styles.list, { backgroundColor: theme.surface }]}>
        {Object.entries(tokens).map(([name, color]) => (
          <View key={name} style={styles.row}>
            <View
              accessible={false}
              style={[
                styles.swatch,
                { backgroundColor: color, borderColor: theme.border },
              ]}
            />
            <View style={styles.name}>
              <Text style={[styles.label, { color: theme.ink }]}>{name}</Text>
              <Text selectable style={[styles.code, { color: theme.muted }]}>
                {color}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <Guide
        sections={[
          {
            link: {
              label: "View original design/colors.ts",
              url: "https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts",
            },
            paragraphs: [
              "Exact values from GloupsApp/gloups, design/colors.ts, revision c789221. The shared package owns the local copy in packages/gloups-ui/src/tokens.ts.",
              "Use semantic roles for content, actions, and surfaces. Brand colors remain available for intentional accents; bright signal colors are not default text colors.",
            ],
            title: "Color provenance and usage",
          },
        ]}
      />
    </View>
  );
};

const meta = {
  component: ColorTokens,
  parameters: {
    actions: { disable: true },
    catalogDescription:
      "The original Gloups palette and the semantic roles used by the native UI.",
    controls: { disable: true },
  },
  title: "Foundations/Colors",
} satisfies Meta<typeof ColorTokens>;

export default meta;

type Story = StoryObj<typeof meta>;

export const BrandPalette: Story = { name: "Brand palette" };

export const LightTheme: Story = {
  args: { kind: "light" },
  name: "Light theme",
};

export const DarkTheme: Story = { args: { kind: "dark" }, name: "Dark theme" };

const SunrisePreview = () => {
  const { colorScheme } = useCatalogTheme();

  return (
    <View style={styles.page}>
      <PageGradient colorScheme={colorScheme} style={styles.gradient} />
      <Guide
        sections={[
          {
            code: `Hero Sky  ${gloupsColors.heroSky}\nPaper Warm  ${gloupsColors.paperWarm}\n\n${gloupsGradients.sunrise}`,
            paragraphs: [
              "Sunrise belongs to the page canvas. Foreground cards stay solid Paper White in light appearance and use the semantic surface color in dark appearance.",
              "Dark pages reuse the source theme’s restrained Sky and Paper Warm overlay. Switch appearance above to inspect both treatments.",
            ],
            title: "Sunrise page background",
          },
        ]}
      />
    </View>
  );
};

export const Sunrise: Story = { render: () => <SunrisePreview /> };
