import { Column, Row, ScrollView, Text } from "@gloups/ui";
import type { ScrollViewProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet, View } from "react-native";

import { UniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  content: { padding: 16 },
  fill: { height: "100%" as const, width: "100%" as const },
  gallery: { gap: 24 },
  item: { padding: 12 },
  viewport: { height: 240, width: "100%" as const },
});

const items = Array.from({ length: 20 }, (_, index) => `Item ${index + 1}`);

const ScrollExample = (args: ScrollViewProps) => {
  const Stack = args.direction === "horizontal" ? Row : Column;

  return (
    <UniversalHost matchContents={false} style={styles.viewport}>
      <ScrollView {...args} style={styles.fill}>
        <Stack spacing={16} style={styles.content}>
          {items.map((item) => (
            <Text key={item} style={styles.item}>
              {item}
            </Text>
          ))}
        </Stack>
      </ScrollView>
    </UniversalHost>
  );
};

const meta = {
  argTypes: {
    children: { control: false },
    direction: { control: "radio", options: ["vertical", "horizontal"] },
    modifiers: { control: false },
    showsIndicators: { control: "boolean" },
  },
  args: { direction: "vertical", showsIndicators: true },
  component: ScrollView,
  parameters: {
    catalogDescription:
      "A bounded scrolling region. The Host has a finite height and does not match contents on the scroll axis; its children can extend beyond the viewport.",
  },
  title: "Layout/ScrollView",
} satisfies Meta<typeof ScrollView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View style={styles.gallery}>
      <ScrollExample {...args} direction="vertical" />
      <ScrollExample {...args} direction="horizontal" />
    </View>
  ),
};

export const Basic: Story = { render: (args) => <ScrollExample {...args} /> };
