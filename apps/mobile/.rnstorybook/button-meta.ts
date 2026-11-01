import { Button } from "@gloups/ui";
import type { Meta } from "@storybook/react-native";
import { fn } from "storybook/test";

export const buttonMeta = {
  argTypes: {
    colorScheme: { control: false },
    disabled: { control: "boolean" },
    fullWidth: { control: "boolean" },
    label: { control: "text" },
    loading: { control: "boolean" },
    loadingLabel: { control: "text" },
    onPress: { control: false },
    testID: { control: false },
    tone: { control: "radio", options: ["default", "destructive"] },
    variant: {
      control: "radio",
      options: ["primary", "secondary", "tertiary"],
    },
  },
  args: {
    disabled: false,
    fullWidth: true,
    label: "Continue",
    loading: false,
    loadingLabel: "Saving…",
    onPress: fn(),
    tone: "default",
    variant: "primary",
  },
  component: Button,
} satisfies Meta<typeof Button>;
