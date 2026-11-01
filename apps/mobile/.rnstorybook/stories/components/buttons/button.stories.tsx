import { Button, buttonThemes } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { StyleSheet, Text, View } from "react-native";

import { buttonMeta } from "../../../button-meta";
import { Guide } from "../../../components/guide";

const styles = StyleSheet.create({
  caption: { fontSize: 14, lineHeight: 21 },
  group: { gap: 12 },
  narrow: { maxWidth: 240, width: "100%" },
  theme: { borderRadius: 18, gap: 12, padding: 20 },
});

const meta = {
  ...buttonMeta,
  parameters: {
    catalogDescription:
      "A clear action with native feedback, scalable labels, and Gloups colors.",
  },
  title: "Components/Buttons/Button",
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Overview: Story = {
  parameters: { actions: { disable: true }, controls: { disable: true } },
  render: (args) => (
    <View style={styles.group}>
      <Button {...args} label="Save changes" variant="primary" />
      <Button {...args} label="Keep editing" variant="secondary" />
      <Button {...args} label="Do this later" variant="tertiary" />
      <Guide
        sections={[
          {
            paragraphs: [
              "Use one primary action per group. Secondary supports an alternative action; tertiary handles lower-emphasis actions. Destructive tone identifies an action that can remove data; confirmation belongs to the caller.",
            ],
            title: "Action hierarchy",
          },
          {
            paragraphs: [
              "Write specific, verb-led labels. Buttons keep a minimum 48-point/dp touch target and grow with system text and longer labels. The visible label is also the accessible name.",
              "Set loading while work is pending and provide a meaningful loadingLabel. Loading and disabled states block activation. Clear loading on success or failure and announce the result in the surrounding UI.",
            ],
            title: "Content and accessibility",
          },
          {
            code: '<Button\n  label="Save changes"\n  onPress={saveChanges}\n  loading={isSaving}\n  loadingLabel="Saving changes…"\n/>',
            paragraphs: [
              "Use Playground to explore the API, feature stories for isolated states, and Recipes / Saving changes for a complete pending-to-success interaction.",
            ],
            title: "Usage",
          },
        ]}
      />
    </View>
  ),
};

export const Playground: Story = {};

export const Primary: Story = { args: { variant: "primary" } };

export const Secondary: Story = {
  args: { label: "Keep editing", variant: "secondary" },
};

export const Tertiary: Story = {
  args: { label: "Do this later", variant: "tertiary" },
};

export const Destructive: Story = {
  args: { label: "Delete entry", tone: "destructive" },
};

export const Disabled: Story = {
  args: { disabled: true },
  render: (args) => (
    <View style={styles.group}>
      <Button {...args} variant="primary" />
      <Button {...args} variant="secondary" />
      <Button {...args} variant="tertiary" />
    </View>
  ),
};

export const Loading: Story = {
  args: { label: "Save changes", loading: true },
};

export const ContentWidth: Story = {
  args: { fullWidth: false, label: "Add entry" },
  name: "Content width",
};

export const LongLabel: Story = {
  args: { label: "Save changes and continue to your daily summary" },
  name: "Long label",
  render: (args) => (
    <View style={styles.narrow}>
      <Button {...args} />
    </View>
  ),
};

export const Themes: Story = {
  render: (args) => (
    <View style={styles.group}>
      {(["light", "dark"] as const).map((scheme) => (
        <View
          key={scheme}
          style={[
            styles.theme,
            { backgroundColor: buttonThemes[scheme].surface },
          ]}
        >
          <Text style={[styles.caption, { color: buttonThemes[scheme].muted }]}>
            {scheme === "light" ? "Light appearance" : "Dark appearance"}
          </Text>
          <Button {...args} colorScheme={scheme} />
          <Button
            {...args}
            colorScheme={scheme}
            label="Keep editing"
            variant="secondary"
          />
          <Button
            {...args}
            colorScheme={scheme}
            label="Do this later"
            variant="tertiary"
          />
        </View>
      ))}
    </View>
  ),
};
