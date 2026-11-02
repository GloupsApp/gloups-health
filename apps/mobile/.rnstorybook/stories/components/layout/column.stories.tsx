import { Button, Column, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet } from "react-native";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" as const },
});

const meta = {
  argTypes: {
    alignment: { control: "radio", options: ["start", "center", "end"] },
    children: { control: false },
    modifiers: { control: false },
    spacing: { control: { max: 40, min: 0, step: 4, type: "range" } },
  },
  args: { alignment: "start", spacing: 12, style: { width: "100%" as const } },
  component: Column,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Vertical native layout, backed by VStack or Compose Column. Alignment controls the horizontal axis.",
  },
  title: "Layout/Column",
} satisfies Meta<typeof Column>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={28} style={styles.fullWidth}>
      {(["start", "center", "end"] as const).map((alignment) => (
        <Column {...args} alignment={alignment} key={alignment}>
          <Text>{`${alignment} alignment`}</Text>
          <Button label="Continue" onPress={fn()} />
        </Column>
      ))}
    </Column>
  ),
};

export const Basic: Story = {
  render: (args) => (
    <Column {...args}>
      <Text>First item</Text>
      <Text>Second item</Text>
      <Button label="Third item" onPress={fn()} />
    </Column>
  ),
};
