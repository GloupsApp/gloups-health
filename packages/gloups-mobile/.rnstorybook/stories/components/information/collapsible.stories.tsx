import { Collapsible, Column, Text } from "@gloups/ui";
import type { CollapsibleProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { useArgs } from "storybook/preview-api";
import { fn } from "storybook/test";

import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" as const },
});

const CollapsibleExample = (args: CollapsibleProps) => {
  const [isOpen, setIsOpen] = useState(args.isOpen);

  return (
    <Collapsible
      {...args}
      isOpen={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        args.onOpenChange(next);
      }}
    >
      <Text>
        Additional details appear here. The caller controls the expanded state.
      </Text>
    </Collapsible>
  );
};

const meta = {
  argTypes: {
    children: { control: false },
    isOpen: { control: "boolean" },
    label: { control: "text" },
    onOpenChange: { control: false },
  },
  args: { isOpen: false, label: "Additional details", onOpenChange: fn() },
  component: Collapsible,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "A labelled disclosure for optional content. isOpen and onOpenChange form the controlled API.",
  },
  title: "Information/Collapsible",
} satisfies Meta<typeof Collapsible>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={24} style={styles.fullWidth}>
      <CollapsibleExample {...args} label="Initially collapsed" />
      <CollapsibleExample {...args} isOpen label="Initially expanded" />
    </Column>
  ),
};

const BasicRender = (args: CollapsibleProps) => {
  const [, updateArgs] = useArgs<CollapsibleProps>();

  return (
    <Collapsible
      {...args}
      onOpenChange={(isOpen) => {
        updateArgs({ isOpen });
        args.onOpenChange(isOpen);
      }}
    >
      <Text>
        Additional details appear here. The caller controls the expanded state.
      </Text>
    </Collapsible>
  );
};

export const Basic: Story = { render: BasicRender };
