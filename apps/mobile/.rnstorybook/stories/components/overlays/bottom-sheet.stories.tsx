import { BottomSheet, Button, RNHostView } from "@gloups/ui";
import type { BottomSheetProps } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useArgs } from "storybook/preview-api";
import { fn } from "storybook/test";

import { useCatalogTheme } from "../../../catalog-theme";
import { UniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  group: { gap: 16 },
});

const SheetPresentation = ({
  args,
  onOpen,
}: {
  args: BottomSheetProps;
  onOpen: () => void;
}) => {
  const { palette } = useCatalogTheme();

  return (
    <View style={styles.group}>
      <UniversalHost>
        <Button label="Open sheet" onPress={onOpen} />
      </UniversalHost>
      <BottomSheet {...args} containerColor={palette.surface}>
        <RNHostView matchContents={{ vertical: true }}>
          <View style={styles.group}>
            <Text accessibilityRole="header" style={{ color: palette.ink }}>
              Review your selection
            </Text>
            <Text style={{ color: palette.muted }}>
              RNHostView makes the native-to-RN boundary explicit. The nested
              Host re-enters native rendering for the action.
            </Text>
            <UniversalHost>
              <Button label="Done" onPress={() => args.onDismiss()} />
            </UniversalHost>
          </View>
        </RNHostView>
      </BottomSheet>
    </View>
  );
};

const SheetExample = (args: BottomSheetProps) => {
  const [isPresented, setIsPresented] = useState(args.isPresented);

  const onDismiss = () => {
    setIsPresented(false);
    args.onDismiss();
  };

  return (
    <SheetPresentation
      args={{ ...args, isPresented, onDismiss }}
      onOpen={() => setIsPresented(true)}
    />
  );
};

const meta = {
  argTypes: {
    children: { control: false },
    contentPadding: { control: "number" },
    isPresented: { control: "boolean" },
    modifiers: { control: false },
    onDismiss: { control: false },
    showDragIndicator: { control: "boolean" },
    snapPoints: { control: "object" },
  },
  args: {
    contentPadding: 24,
    isPresented: false,
    onDismiss: fn(),
    showDragIndicator: true,
    snapPoints: ["half", "full"],
  },
  component: BottomSheet,
  parameters: {
    catalogDescription:
      "A controlled modal sheet. Children are RN views on every platform. Half/full snap points are shared; fraction and height snap points have platform-specific behavior.",
  },
  title: "Overlays/BottomSheet",
} satisfies Meta<typeof BottomSheet>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => <SheetExample {...args} />,
};

const BasicRender = (args: BottomSheetProps) => {
  const [, updateArgs] = useArgs<BottomSheetProps>();

  const onDismiss = () => {
    updateArgs({ isPresented: false });
    args.onDismiss();
  };

  return (
    <SheetPresentation
      args={{ ...args, onDismiss }}
      onOpen={() => updateArgs({ isPresented: true })}
    />
  );
};

export const Basic: Story = { render: BasicRender };
