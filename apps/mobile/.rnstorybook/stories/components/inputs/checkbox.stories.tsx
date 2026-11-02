import { Checkbox, Column, Text } from "@gloups/ui";
import type { CheckboxProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { useArgs } from "storybook/preview-api";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const CheckboxExample = (args: CheckboxProps) => {
  const [value, setValue] = useState(args.value);

  return (
    <Column spacing={12}>
      <Checkbox
        {...args}
        onValueChange={(next) => {
          setValue(next);
          args.onValueChange(next);
        }}
        value={value}
      />
      <Text>{value ? "Selected" : "Not selected"}</Text>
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
    label: "Include in summary",
    onValueChange: fn(),
    value: false,
  },
  component: Checkbox,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "A labelled, controlled choice. Keep the selected value in the caller and update it from onValueChange.",
  },
  title: "Inputs/Checkbox",
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={20}>
      <CheckboxExample {...args} />
      <Checkbox {...args} disabled label="Disabled, selected" value />
      <Checkbox
        {...args}
        disabled
        label="Disabled, not selected"
        value={false}
      />
    </Column>
  ),
};

const BasicRender = (args: CheckboxProps) => {
  const [, updateArgs] = useArgs<CheckboxProps>();

  return (
    <Column spacing={12}>
      <Checkbox
        {...args}
        onValueChange={(value) => {
          updateArgs({ value });
          args.onValueChange(value);
        }}
      />
      <Text>{args.value ? "Selected" : "Not selected"}</Text>
    </Column>
  );
};

export const Basic: Story = { render: BasicRender };
