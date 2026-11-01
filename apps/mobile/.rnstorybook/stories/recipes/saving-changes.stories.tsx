import { Button } from "@gloups/ui";
import type { ButtonProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { buttonMeta } from "../../button-meta";
import { useCatalogTheme } from "../../catalog-theme";

const styles = StyleSheet.create({
  caption: { fontSize: 14, lineHeight: 21 },
  group: { gap: 16 },
});

const SaveExample = (args: ButtonProps) => {
  const { palette } = useCatalogTheme();
  const [loading, setLoading] = useState(false);
  const [saves, setSaves] = useState(0);

  useEffect(() => {
    if (!loading) {
      return;
    }

    const timer = setTimeout(() => {
      setLoading(false);
      setSaves((value) => value + 1);
    }, 1200);

    return () => clearTimeout(timer);
  }, [loading]);

  return (
    <View style={styles.group}>
      <Text style={[styles.caption, { color: palette.muted }]}>
        Save a sample entry. Repeated presses are blocked while the save is
        pending.
      </Text>
      <Button
        {...args}
        loading={loading}
        onPress={() => {
          args.onPress();
          setLoading(true);
        }}
      />
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.caption, { color: palette.muted }]}
      >
        {saves === 0 ? "Ready to save." : `Changes saved · ${saves}`}
      </Text>
    </View>
  );
};

const meta = {
  ...buttonMeta,
  args: {
    ...buttonMeta.args,
    label: "Save changes",
    loadingLabel: "Saving changes…",
  },
  parameters: {
    catalogDescription:
      "Compose a controlled button with pending state and an announced result.",
  },
  title: "Recipes/Saving changes",
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SaveChanges: Story = {
  name: "Save changes",
  render: (args) => <SaveExample {...args} />,
};
