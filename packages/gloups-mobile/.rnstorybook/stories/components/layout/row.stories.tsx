import { Button, Column, Row, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet } from "react-native";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  tall: { paddingVertical: 24 },
});

const meta = {
  argTypes: {
    alignment: { control: "radio", options: ["start", "center", "end"] },
    children: { control: false },
    modifiers: { control: false },
    spacing: { control: { max: 40, min: 0, step: 4, type: "range" } },
  },
  args: { alignment: "center", spacing: 12 },
  component: Row,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Horizontal native layout. Spacing is between siblings; alignment controls the cross (vertical) axis.",
  },
  title: "Layout/Row",
} satisfies Meta<typeof Row>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={24}>
      {(["start", "center", "end"] as const).map((alignment) => (
        <Column key={alignment} spacing={8}>
          <Text>{alignment}</Text>
          <Row {...args} alignment={alignment}>
            <Text style={styles.tall}>Tall content</Text>
            <Button label="Action" onPress={fn()} />
          </Row>
        </Column>
      ))}
    </Column>
  ),
};

export const Basic: Story = {
  render: (args) => (
    <Row {...args}>
      <Button label="One" onPress={fn()} />
      <Button label="Two" onPress={fn()} variant="outlined" />
      <Text>Three</Text>
    </Row>
  ),
};
