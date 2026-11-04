import { Button, Column, gloupsThemes, Host, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet, View } from "react-native";
import { fn } from "storybook/test";

import { UniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  bounded: { height: 240, width: "100%" },
  gallery: { gap: 24 },
  intrinsic: { width: "100%" },
  panel: { borderRadius: 12, padding: 20 },
});

const meta = {
  argTypes: {
    children: { control: false },
    colorScheme: { control: "radio", options: ["light", "dark"] },
    ignoreSafeArea: { control: "radio", options: ["all", "keyboard"] },
    matchContents: { control: "boolean" },
    seedColor: { control: "color" },
  },
  args: {
    colorScheme: "light",
    ignoreSafeArea: "all",
    matchContents: true,
    seedColor: "#1f2025",
  },
  component: Host,
  parameters: {
    catalogDescription:
      "The boundary between RN layout and SwiftUI or Compose. Seed color becomes iOS tint and an Android Material palette; native children use Row/Column rather than Yoga.",
  },
  title: "Layout/Host",
} satisfies Meta<typeof Host>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <View style={styles.gallery}>
      {(["light", "dark"] as const).map((scheme) => (
        <UniversalHost colorScheme={scheme} key={scheme} seedColor="#415eee">
          <Column
            spacing={12}
            style={{
              ...styles.panel,
              backgroundColor: gloupsThemes[scheme].surface,
            }}
          >
            <Text>{`${scheme} appearance`}</Text>
            <Button label="Native themed action" onPress={fn()} />
          </Column>
        </UniversalHost>
      ))}
    </View>
  ),
};

export const Basic: Story = {
  render: (args) => (
    <Host
      {...args}
      style={args.matchContents ? styles.intrinsic : styles.bounded}
    >
      <Column spacing={12}>
        <Text>Hosted native content</Text>
        <Button label="Continue" onPress={fn()} />
      </Column>
    </Host>
  ),
};
