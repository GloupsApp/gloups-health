import { gloupsColors } from "@gloups/ui";
import { registerRootComponent } from "expo";

import { view } from "./storybook.requires";

const Storybook = view.getStorybookUI({
  initialSelection: { kind: "Welcome", name: "Introduction" },
  shouldPersistSelection: false,
  theme: {
    brand: {
      title: "Gloups",
      url: "https://github.com/GloupsApp/gloups-health",
    },
    color: {
      primary: gloupsColors.metricBlue,
      secondary: gloupsColors.metricBlue,
    },
  },
});

registerRootComponent(Storybook);

export default Storybook;
