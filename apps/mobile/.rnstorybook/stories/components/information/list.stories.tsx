import { List, ListItem, Text } from "@gloups/ui";
import type { ListProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useCallback, useState } from "react";
import { StyleSheet } from "react-native";

import { UniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  compactViewport: { height: 240, width: "100%" as const },
  viewport: { height: 320, width: "100%" as const },
});

const entries = [
  {
    detail: "A short overview to start the day",
    id: "morning",
    title: "Morning summary",
  },
  {
    detail: "An update for the middle of the day",
    id: "afternoon",
    title: "Afternoon summary",
  },
  {
    detail: "Review the day at a glance",
    id: "evening",
    title: "Evening summary",
  },
];

const ListExample = (args: ListProps) => {
  const [selected, setSelected] = useState("morning");

  const renderItem = useCallback(
    ({ item, index }: { item: (typeof entries)[number]; index: number }) => (
      <ListItem
        onPress={() => setSelected(item.id)}
        supportingText={item.detail}
      >
        <ListItem.Leading>
          <Text>{String(index + 1)}</Text>
        </ListItem.Leading>
        <Text>{item.title}</Text>
        <ListItem.Trailing>
          <Text>{selected === item.id ? "Selected" : ""}</Text>
        </ListItem.Trailing>
      </ListItem>
    ),
    [selected]
  );

  return (
    <UniversalHost matchContents={false} style={styles.viewport}>
      <List {...args}>
        <List.ForEach data={entries} keyExtractor={(item) => item.id}>
          {renderItem}
        </List.ForEach>
      </List>
    </UniversalHost>
  );
};

const meta = {
  argTypes: {
    children: { control: false },
    onRefresh: { control: false },
    testID: { control: "text" },
  },
  args: { testID: "catalog-list" },
  component: List,
  parameters: {
    catalogDescription:
      "A bounded list with List.ForEach and stable item keys. ListItem supplies leading, headline, supporting and trailing slots; selection in this example lives outside recycled rows.",
  },
  title: "Information/List",
} satisfies Meta<typeof List>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => <ListExample {...args} />,
};

export const Basic: Story = {
  render: (args) => (
    <UniversalHost matchContents={false} style={styles.compactViewport}>
      <List {...args}>
        <ListItem supportingText="Supporting detail">
          <Text>A simple row</Text>
        </ListItem>
        <ListItem>
          <Text>Another row</Text>
          <ListItem.Supporting>
            <Text>A custom supporting slot</Text>
          </ListItem.Supporting>
        </ListItem>
      </List>
    </UniversalHost>
  ),
};
