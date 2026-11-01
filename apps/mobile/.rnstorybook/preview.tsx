import type { Preview } from "@storybook/react-native";

import { WithCatalogFrame } from "./components/catalog-frame";

const preview: Preview = {
  decorators: [WithCatalogFrame],
  globalTypes: {
    colorScheme: {
      description: "Preview appearance",
      toolbar: { items: ["system", "light", "dark"] },
    },
  },
  initialGlobals: { colorScheme: "system" },
  parameters: {
    controls: { expanded: true },
    options: {
      storySort: {
        includeNames: true,
        order: [
          "Welcome",
          ["Introduction", "Getting started", "Contributing", "Changelog"],
          "Foundations",
          ["Colors", ["Brand palette", "Light theme", "Dark theme", "Sunrise"]],
          "Components",
          [
            "Buttons",
            [
              "Button",
              [
                "Overview",
                "Playground",
                "Primary",
                "Secondary",
                "Tertiary",
                "Destructive",
                "Disabled",
                "Loading",
                "Content width",
                "Long label",
                "Themes",
              ],
            ],
          ],
          "Recipes",
          "*",
        ],
      },
    },
  },
};

export default preview;
