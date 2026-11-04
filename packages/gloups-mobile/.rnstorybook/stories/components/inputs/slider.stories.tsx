import { Column, Slider, Text } from "@gloups/ui";
import type { SliderProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { useArgs } from "storybook/preview-api";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" as const },
});

const SliderExample = (args: SliderProps) => {
  const [value, setValue] = useState(args.value);

  return (
    <Column spacing={12} style={styles.fullWidth}>
      <Text>{`Value: ${Math.round(value)}`}</Text>
      <Slider
        {...args}
        onValueChange={(next) => {
          setValue(next);
          args.onValueChange(next);
        }}
        value={value}
      />
    </Column>
  );
};

const meta = {
  argTypes: {
    disabled: { control: "boolean" },
    max: { control: "number" },
    min: { control: "number" },
    modifiers: { control: false },
    onValueChange: { control: false },
    step: { control: "number" },
    value: { control: "number" },
  },
  args: {
    disabled: false,
    max: 100,
    min: 0,
    onValueChange: fn(),
    step: 5,
    value: 40,
  },
  component: Slider,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "A controlled value in a bounded range. The surrounding Host gives this flexible-width native control finite width.",
  },
  title: "Inputs/Slider",
} satisfies Meta<typeof Slider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={24} style={styles.fullWidth}>
      <SliderExample {...args} />
      <Text>Disabled</Text>
      <Slider {...args} disabled />
    </Column>
  ),
};

const BasicRender = (args: SliderProps) => {
  const [, updateArgs] = useArgs<SliderProps>();

  return (
    <Column spacing={12} style={styles.fullWidth}>
      <Text>{`Value: ${Math.round(args.value)}`}</Text>
      <Slider
        {...args}
        onValueChange={(value) => {
          updateArgs({ value });
          args.onValueChange(value);
        }}
      />
    </Column>
  );
};

export const Basic: Story = { render: BasicRender };
