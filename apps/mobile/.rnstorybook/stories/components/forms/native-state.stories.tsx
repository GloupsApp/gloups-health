import {
  Button,
  Column,
  Row,
  Text,
  TextInput,
  useNativeState,
} from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { StyleSheet } from "react-native";

import { useCatalogTheme } from "../../../catalog-theme";
import { withUniversalHost } from "../../../components/universal-host";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" as const },
  input: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    width: "100%" as const,
  },
});

const NativeStateExample = ({ initialValue }: { initialValue: string }) => {
  const { palette } = useCatalogTheme();
  const value = useNativeState(initialValue);
  const [snapshot, setSnapshot] = useState(initialValue);

  return (
    <Column spacing={16} style={styles.fullWidth}>
      <TextInput
        accessibilityLabel="Native state example"
        style={{ ...styles.input, borderColor: palette.muted }}
        textStyle={{ color: palette.ink }}
        value={value}
      />
      <Row spacing={12}>
        <Button
          label="Set sample text"
          onPress={() => value.set("Sample text")}
        />
        <Button
          label="Read state"
          onPress={() => setSnapshot(value.get())}
          variant="outlined"
        />
      </Row>
      <Text>{`Last read: ${snapshot || "(empty)"}`}</Text>
      <Text>
        Native writes are asynchronous and do not re-render React. Read state in
        a later event instead of immediately after setting it.
      </Text>
    </Column>
  );
};

const meta = {
  argTypes: { initialValue: { control: "text" } },
  args: { initialValue: "Hello" },
  component: NativeStateExample,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "Expo's useNativeState hook returns an observable object for native inputs. This story demonstrates .set() and .get(); it adds no Gloups API.",
  },
  title: "Forms/useNativeState",
} satisfies Meta<typeof NativeStateExample>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => <NativeStateExample {...args} />,
};

export const Basic: Story = {
  render: (args) => <NativeStateExample key={args.initialValue} {...args} />,
};
