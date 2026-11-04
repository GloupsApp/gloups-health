import { GloupsCard, GloupsScreenHeader } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet, Text, View } from "react-native";

import { useCatalogTheme } from "../../../catalog-theme";

const styles = StyleSheet.create({
  card: { padding: 16 },
  screen: { gap: 20 },
});

const meta = {
  args: { title: "Journal" },
  component: GloupsScreenHeader,
  parameters: {
    catalogDescription: "A screen title and a themed card for related content.",
  },
  title: "Layout/GloupsScreenHeader",
} satisfies Meta<typeof GloupsScreenHeader>;

export default meta;

type Story = StoryObj<typeof meta>;

const HeaderExample = ({ title }: { title: string }) => {
  const { colorScheme, palette } = useCatalogTheme();

  return (
    <View style={styles.screen}>
      <GloupsScreenHeader colorScheme={colorScheme} title={title} />
      <GloupsCard colorScheme={colorScheme} style={styles.card}>
        <Text style={{ color: palette.ink }}>No entries for this day.</Text>
      </GloupsCard>
    </View>
  );
};

export const Examples: Story = {
  render: ({ title }) => <HeaderExample title={title} />,
};
