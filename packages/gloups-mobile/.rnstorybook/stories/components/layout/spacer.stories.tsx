import { Column, Row, Spacer, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet } from "react-native";

import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" as const },
});

const meta = {
  argTypes: {
    flexible: { control: "boolean" },
    modifiers: { control: false },
    size: { control: { max: 80, min: 0, step: 4, type: "range" } },
  },
  args: { flexible: false, size: 24 },
  component: Spacer,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Empty space along the parent stack's main axis. A flexible spacer needs finite remaining space to distribute.",
  },
  title: "Layout/Spacer",
} satisfies Meta<typeof Spacer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <Column spacing={24} style={styles.fullWidth}>
      <Text>Fixed horizontal space</Text>
      <Row>
        <Text>Before</Text>
        <Spacer size={40} />
        <Text>After</Text>
      </Row>
      <Text>Flexible horizontal space</Text>
      <Row style={styles.fullWidth}>
        <Text>Leading</Text>
        <Spacer flexible />
        <Text>Trailing</Text>
      </Row>
      <Text>Fixed vertical space</Text>
      <Column>
        <Text>Above</Text>
        <Spacer size={28} />
        <Text>Below</Text>
      </Column>
    </Column>
  ),
};

export const Basic: Story = {
  render: (args) => (
    <Row style={styles.fullWidth}>
      <Text>Leading</Text>
      <Spacer {...args} />
      <Text>Trailing</Text>
    </Row>
  ),
};
