import { Column, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet } from "react-native";

import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  centered: { textAlign: "center" },
  fullWidth: { width: "100%" as const },
  headline: { fontSize: 24, fontWeight: "700" },
  narrow: { width: 200 },
});

const meta = {
  argTypes: {
    children: { control: "text" },
    hidden: { control: "boolean" },
    modifiers: { control: false },
    numberOfLines: { control: "number" },
    textStyle: { control: "object" },
  },
  args: {
    children: "A clear message in the native text style.",
    hidden: false,
  },
  component: Text,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Text uses native typography by default. textStyle is a selected shared style API; explicit font sizes demonstrate styling rather than a new Gloups typography scale.",
  },
  title: "Typography/Text",
} satisfies Meta<typeof Text>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <Column spacing={20} style={styles.fullWidth}>
      <Text>Default native typography</Text>
      <Text textStyle={styles.headline}>Explicit size and weight</Text>
      <Text textStyle={styles.centered} style={styles.fullWidth}>
        Centered text
      </Text>
      <Text style={styles.fullWidth}>
        A longer message wraps to the available width. Leave numberOfLines unset
        when the full message should remain visible.
      </Text>
      <Text numberOfLines={1} style={styles.narrow}>
        This single line deliberately demonstrates truncation when the available
        width is limited.
      </Text>
    </Column>
  ),
};

export const Basic: Story = {};
