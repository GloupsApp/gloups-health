import { Column, Text, TextInput, useNativeState } from "@gloups/ui";
import type { TextInputProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { fn } from "storybook/test";

import { useCatalogTheme } from "../../../catalog-theme";
import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" as const },
  input: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    width: "100%" as const,
  },
});

const InputExample = (args: TextInputProps) => {
  const { palette } = useCatalogTheme();
  const value = useNativeState(args.defaultValue ?? "");
  const [preview, setPreview] = useState(args.defaultValue ?? "");

  return (
    <Column spacing={12} style={styles.fullWidth}>
      <TextInput
        {...args}
        onChangeText={(next) => {
          setPreview(next);
          args.onChangeText?.(next);
        }}
        style={{ ...styles.input, borderColor: palette.muted }}
        textStyle={{ color: palette.ink }}
        value={value}
      />
      <Text>
        {args.secureTextEntry
          ? "Password contents are hidden."
          : `Current text: ${preview || "(empty)"}`}
      </Text>
    </Column>
  );
};

const meta = {
  argTypes: {
    accessibilityLabel: { control: "text" },
    defaultValue: { control: "text" },
    editable: { control: "boolean" },
    modifiers: { control: false },
    multiline: { control: "boolean" },
    onChangeText: { control: false },
    placeholder: { control: "text" },
    secureTextEntry: { control: "boolean" },
    value: { control: false },
  },
  args: {
    accessibilityLabel: "Display name",
    defaultValue: "",
    editable: true,
    multiline: false,
    onChangeText: fn(),
    placeholder: "Type a display name",
    secureTextEntry: false,
  },
  component: TextInput,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Expo's native text input. Controlled value uses useNativeState, not a plain string; onChangeText receives text. The examples use synthetic content.",
  },
  title: "Inputs/TextInput",
} satisfies Meta<typeof TextInput>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={24} style={styles.fullWidth}>
      <InputExample {...args} />
      <InputExample
        {...args}
        accessibilityLabel="Password"
        placeholder="Password"
        secureTextEntry
      />
      <InputExample
        {...args}
        accessibilityLabel="Read-only sample"
        defaultValue="Example text"
        editable={false}
      />
      <InputExample
        {...args}
        accessibilityLabel="Notes"
        multiline
        placeholder="Write a few lines"
      />
    </Column>
  ),
};

export const Basic: Story = {
  render: (args) => <InputExample key={args.defaultValue} {...args} />,
};
