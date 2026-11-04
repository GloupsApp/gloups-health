import { Column, Picker, Text } from "@gloups/ui";
import type { PickerProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { useArgs } from "storybook/preview-api";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const PickerExample = ({
  appearance = "menu",
  enabled = true,
  selectedValue,
  onValueChange,
}: PickerProps<string>) => {
  const [value, setValue] = useState(selectedValue);

  return (
    <Column spacing={12}>
      <Text>Summary frequency</Text>
      <Picker
        appearance={appearance}
        enabled={enabled}
        onValueChange={(next) => {
          setValue(next);
          onValueChange(next);
        }}
        selectedValue={value}
      >
        <Picker.Item label="Daily" value="daily" />
        <Picker.Item label="Weekly" value="weekly" />
        <Picker.Item label="Monthly" value="monthly" />
      </Picker>
      <Text>{`Selected: ${value}`}</Text>
    </Column>
  );
};

const meta = {
  argTypes: {
    appearance: { control: "radio", options: ["menu", "wheel"] },
    enabled: { control: "boolean" },
    onValueChange: { control: false },
    selectedValue: {
      control: "select",
      options: ["daily", "weekly", "monthly"],
    },
  },
  args: {
    appearance: "menu",
    enabled: true,
    onValueChange: fn(),
    selectedValue: "daily",
  },
  component: PickerExample,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Picker.Item declares labelled choices. Wheel is iOS-only; Android and web fall back to their dropdown presentation.",
  },
  title: "Inputs/Picker",
} satisfies Meta<typeof PickerExample>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={24}>
      <PickerExample {...args} />
      <PickerExample {...args} appearance="wheel" />
      <PickerExample {...args} enabled={false} />
    </Column>
  ),
};

const BasicRender = (args: PickerProps<string>) => {
  const [, updateArgs] = useArgs<PickerProps<string>>();

  return (
    <Column spacing={12}>
      <Text>Summary frequency</Text>
      <Picker
        {...args}
        onValueChange={(selectedValue) => {
          updateArgs({ selectedValue });
          args.onValueChange(selectedValue);
        }}
      >
        <Picker.Item label="Daily" value="daily" />
        <Picker.Item label="Weekly" value="weekly" />
        <Picker.Item label="Monthly" value="monthly" />
      </Picker>
      <Text>{`Selected: ${args.selectedValue}`}</Text>
    </Column>
  );
};

export const Basic: Story = { render: BasicRender };
