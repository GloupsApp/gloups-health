import { Button, Column, Row, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const meta = {
  argTypes: {
    children: { control: false },
    disabled: { control: "boolean" },
    label: { control: "text" },
    modifiers: { control: false },
    onPress: { control: false },
    variant: { control: "radio", options: ["filled", "outlined", "text"] },
  },
  args: {
    disabled: false,
    label: "Continue",
    onPress: fn(),
    variant: "filled",
  },
  component: Button,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Expo's filled, outlined and text actions. A Host supplies native layout and theme; pending state and confirmation belong to the caller.",
  },
  title: "Inputs/Button",
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={20}>
      <Text>Action emphasis</Text>
      <Row alignment="center" spacing={12}>
        <Button {...args} label="Save" variant="filled" />
        <Button {...args} label="Keep editing" variant="outlined" />
        <Button {...args} label="Later" variant="text" />
      </Row>
      <Text>Disabled</Text>
      <Button {...args} disabled label="Unavailable" />
      <Text>Custom content replaces the label prop</Text>
      <Button {...args}>
        <Text>Continue to review</Text>
      </Button>
    </Column>
  ),
};

export const Basic: Story = {};
