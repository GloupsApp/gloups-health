import type { StorybookConfig } from "@storybook/react-native";

const config: StorybookConfig = {
  deviceAddons: [
    "@storybook/addon-ondevice-controls",
    "@storybook/addon-ondevice-actions",
  ],
  stories: ["./stories/**/*.stories.tsx"],
};

export default config;
