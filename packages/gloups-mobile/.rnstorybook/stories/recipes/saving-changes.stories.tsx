import { Button } from "@gloups/ui";
import type { ButtonProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { fn } from "storybook/test";

import { useCatalogTheme } from "../../catalog-theme";
import { UniversalHost } from "../../components/universal-host";

const styles = StyleSheet.create({
  group: { gap: 16 },
});

const SaveExample = (args: ButtonProps) => {
  const { palette } = useCatalogTheme();
  const [pending, setPending] = useState(false);
  const [saves, setSaves] = useState(0);

  useEffect(() => {
    if (!pending) {
      return;
    }

    const timer = setTimeout(() => {
      setPending(false);
      setSaves((value) => value + 1);
    }, 1200);

    return () => clearTimeout(timer);
  }, [pending]);

  let status = "Ready to save.";

  if (pending) {
    status = "Saving changes…";
  } else if (saves > 0) {
    status = `Changes saved · ${saves}`;
  }

  return (
    <View style={styles.group}>
      <Text style={{ color: palette.muted }}>
        The caller changes the label and disables the unchanged Expo Button
        while a synthetic save is pending.
      </Text>
      <UniversalHost>
        <Button
          {...args}
          disabled={Boolean(pending || args.disabled)}
          label={pending ? "Saving changes…" : (args.label ?? "Save changes")}
          onPress={() => {
            if (pending || args.disabled) {
              return;
            }

            args.onPress?.();
            setPending(true);
          }}
        />
      </UniversalHost>
      <Text accessibilityLiveRegion="polite" style={{ color: palette.muted }}>
        {status}
      </Text>
    </View>
  );
};

const meta = {
  argTypes: {
    disabled: { control: "boolean" },
    label: { control: "text" },
    onPress: { control: false },
    variant: { control: "radio", options: ["filled", "outlined", "text"] },
  },
  args: {
    disabled: false,
    label: "Save changes",
    onPress: fn(),
    variant: "filled",
  },
  component: Button,
  parameters: {
    catalogDescription:
      "Application-owned pending state using only Expo's label, disabled and onPress props, with a result announcement in the surrounding RN content.",
  },
  title: "Recipes/Saving changes",
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = { render: (args) => <SaveExample {...args} /> };
