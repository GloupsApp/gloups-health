import { Column, Icon, Row, Text } from "@gloups/ui";
import type { Meta, StoryObj } from "@storybook/react-native";

import { withUniversalHost } from "../../../components/universal-host";
import starAsset from "./star.xml";

// Static assets work through the facade without Expo's import-source Babel rewrite.
const star = Icon.select({ android: starAsset, ios: "star.fill" });

const meta = {
  argTypes: {
    accessibilityLabel: { control: "text" },
    color: { control: "color" },
    modifiers: { control: false },
    name: { control: false },
    size: { control: { max: 64, min: 16, step: 4, type: "range" } },
  },
  args: {
    accessibilityLabel: "Favorite",
    color: "#415eee",
    name: star,
    size: 24,
  },
  component: Icon,
  decorators: [withUniversalHost],
  parameters: {
    catalogDescription:
      "An SF Symbol on iOS and XML vector on Android. Expo's web Icon intentionally renders nothing. Pair icons with visible text; iOS Icon accessibilityLabel is not wired upstream.",
  },
  title: "Typography/Icon",
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Examples: Story = {
  parameters: { controls: { disable: true } },
  render: (args) => (
    <Column spacing={20}>
      <Text>View these native icons on iOS or Android.</Text>
      <Row alignment="center" spacing={16}>
        {[20, 32, 48].map((size) => (
          <Icon {...args} key={size} size={size} />
        ))}
        <Text>Favorite</Text>
      </Row>
    </Column>
  ),
};

export const Basic: Story = {
  render: (args) => (
    <Row alignment="center" spacing={12}>
      <Icon {...args} />
      <Text>Favorite</Text>
    </Row>
  ),
};
