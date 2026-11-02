import { Checkbox, FieldGroup, Switch, Text } from "@gloups/ui";
import type { FieldGroupProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { StyleSheet } from "react-native";

import { UniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  viewport: { height: 360, width: "100%" as const },
});

const GroupExample = (args: FieldGroupProps) => {
  const [notifications, setNotifications] = useState(true);
  const [summary, setSummary] = useState(false);

  return (
    <UniversalHost matchContents={false} style={styles.viewport}>
      <FieldGroup {...args}>
        <FieldGroup.Section title="Preferences">
          <Switch
            label="Notifications"
            onValueChange={setNotifications}
            value={notifications}
          />
          <Checkbox
            label="Include a weekly summary"
            onValueChange={setSummary}
            value={summary}
          />
          <FieldGroup.SectionFooter>
            <Text>These sample preferences are stored only in this story.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <FieldGroup.Section>
          <FieldGroup.SectionHeader>
            <Text>About this example</Text>
          </FieldGroup.SectionHeader>
          <Text>
            Sections group related rows using the native form presentation.
          </Text>
        </FieldGroup.Section>
      </FieldGroup>
    </UniversalHost>
  );
};

const meta = {
  argTypes: {
    children: { control: false },
    disabled: { control: "boolean" },
    modifiers: { control: false },
  },
  args: { disabled: false },
  component: FieldGroup,
  parameters: {
    catalogDescription:
      "A scrollable settings form. Section, SectionHeader and SectionFooter are upstream composition slots. The Host gives the form a bounded height.",
  },
  title: "Forms/FieldGroup",
} satisfies Meta<typeof FieldGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => <GroupExample {...args} />,
};

export const Basic: Story = { render: (args) => <GroupExample {...args} /> };
