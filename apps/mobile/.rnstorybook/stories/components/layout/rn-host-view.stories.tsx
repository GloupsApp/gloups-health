import { Button, Column, RNHostView } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet, Text, View } from "react-native";
import { fn } from "storybook/test";

import { useCatalogTheme } from "../../../catalog-theme";
import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: 1, gap: 8, padding: 16 },
  fullWidth: { width: "100%" as const },
});

const NativeContent = () => {
  const { palette } = useCatalogTheme();

  return (
    <View
      style={{
        ...styles.card,
        backgroundColor: palette.surface,
        borderColor: palette.border,
      }}
    >
      <Text style={{ color: palette.ink }}>
        This content uses React Native layout.
      </Text>
      <Text style={{ color: palette.muted }}>
        Wrap multiple RN elements in one parent View.
      </Text>
    </View>
  );
};

const meta = {
  argTypes: {
    children: { control: false },
    matchContents: { control: "boolean" },
    modifiers: { control: false },
  },
  args: {
    children: <NativeContent />,
    matchContents: { vertical: true },
    style: { width: "100%" as const },
  },
  component: RNHostView,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Embeds one RN subtree inside native layout. Only the first child is measured. Returning to Expo UI inside that RN subtree requires another Host.",
  },
  title: "Layout/RNHostView",
} satisfies Meta<typeof RNHostView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <Column spacing={16} style={styles.fullWidth}>
      <RNHostView matchContents={{ vertical: true }} style={styles.fullWidth}>
        <NativeContent />
      </RNHostView>
      <Button label="Native action below" onPress={fn()} />
    </Column>
  ),
};

export const Basic: Story = {
  render: (args) => {
    const style = { ...args.style };

    if (!args.matchContents) {
      style.height = 160;
    }

    return (
      <RNHostView {...args} style={style}>
        <NativeContent />
      </RNHostView>
    );
  },
};
