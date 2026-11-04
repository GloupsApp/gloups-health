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
      storySort: (a: { title: string }, b: { title: string }) => {
        const categories = [
          "Docs Overview",
          "Foundations",
          "Layout",
          "Forms",
          "Inputs",
          "Typography",
          "Information",
          "Overlays",
          "Navigation",
        ];

        const categoryIndex = (title: string) => {
          const index = categories.indexOf(title.split("/")[0] ?? "");

          return index === -1 ? categories.length : index;
        };

        const categoryDifference =
          categoryIndex(a.title) - categoryIndex(b.title);

        if (categoryDifference !== 0) {
          return categoryDifference;
        }

        return a.title.localeCompare(b.title, undefined, { numeric: true });
      },
    },
  },
};

export default preview;
