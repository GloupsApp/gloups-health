import { Column, Switch, Text } from "@gloups/ui";
import type { SwitchProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { useArgs } from "storybook/preview-api";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const SwitchExample = (args: SwitchProps) => {
  const [value, setValue] = useState(args.value);

  return (
    <Column spacing={12}>
      <Switch
        {...args}
        onValueChange={(next) => {
          setValue(next);
          args.onValueChange(next);
        }}
        value={value}
      />
      <Text>{value ? "Notifications enabled" : "Notifications disabled"}</Text>
    </Column>
  );
};

const meta = {
  argTypes: {
    disabled: { control: "boolean" },
    label: { control: "text" },
    modifiers: { control: false },
    onValueChange: { control: false },
    value: { control: "boolean" },
  },
  args: {
    disabled: false,
    label: "Notifications",
    onValueChange: fn(),
    value: true,
  },
  component: Switch,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "A controlled on/off setting, backed by the native switch on each device.",
  },
  title: "Inputs/Switch",
} satisfies Meta<typeof Switch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={20}>
      <SwitchExample {...args} />
      <Switch {...args} disabled label="Disabled, on" value />
      <Switch {...args} disabled label="Disabled, off" value={false} />
    </Column>
  ),
};

const BasicRender = (args: SwitchProps) => {
  const [, updateArgs] = useArgs<SwitchProps>();

  return (
    <Column spacing={12}>
      <Switch
        {...args}
        onValueChange={(value) => {
          updateArgs({ value });
          args.onValueChange(value);
        }}
      />
      <Text>
        {args.value ? "Notifications enabled" : "Notifications disabled"}
      </Text>
    </Column>
  );
};

export const Basic: Story = { render: BasicRender };
