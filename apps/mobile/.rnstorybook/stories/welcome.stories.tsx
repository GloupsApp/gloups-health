import type { Meta, StoryObj } from "@storybook/react-native";

import { Guide } from "../components/guide";

const meta = {
  component: Guide,
  parameters: { actions: { disable: true }, controls: { disable: true } },
  title: "Welcome",
} satisfies Meta<typeof Guide>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Introduction: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Explore the shared UI for the Gloups iOS and Android apps. This catalog starts with one component: Button.",
          "The brand palette, light and dark themes, Sunrise background, and card colors come from GloupsApp/gloups. Foundations shows their names and exact values.",
        ],
        title: "The Gloups component catalog",
      },
      {
        paragraphs: [
          "Welcome explains setup and contribution. Foundations documents design tokens. Components groups UI by function. Recipes shows realistic interactions using the same components.",
          "Start at Components / Buttons / Button / Overview for usage guidance, then open Playground to edit props. Feature stories isolate variants and edge cases.",
          "Choose System, Light, or Dark above any story. Open Controls to change inputs and Actions to inspect press callbacks. Preview the same stories on both native platforms.",
        ],
        title: "Find what you need",
      },
      {
        link: {
          label: "Report a component issue",
          url: "https://github.com/GloupsApp/gloups-health/issues",
        },
        paragraphs: [
          "Maintained by GloupsApp in gloups-health. Report issues with the story name, platform, appearance, reproduction steps, and a screenshot. Catalog interactions use sample state and need no account or API.",
        ],
        title: "Maintainers and feedback",
      },
    ],
  },
  parameters: {
    catalogDescription: "A shared visual language, with real native controls.",
  },
};

export const GettingStarted: Story = {
  args: {
    sections: [
      {
        code: "bun install --frozen-lockfile\nbun run storybook:ios\n# Or: bun run storybook:android\n# Or: bun run storybook:web",
        paragraphs: [
          "Run from the repository root with the pinned Node and Bun versions. Choose one launch command. Metro serves the catalog on port 8086, independently of the API.",
          "Use SDK 58 Expo Go or rebuild your native development client after installing native dependencies. Restart Metro after changing dependencies or switching entry points.",
        ],
        title: "Run the catalog",
      },
      {
        code: 'import { Button } from "@gloups/ui";\n\n<Button\n  label="Save changes"\n  onPress={saveChanges}\n  loading={isSaving}\n  loadingLabel="Saving changes…"\n/>',
        paragraphs: [
          "Import from the shared package. A Button owns its Expo UI Host, so it can sit directly in a React Native layout. The caller owns pending state and asynchronous work.",
        ],
        title: "Use a component",
      },
      {
        code: 'import { gloupsColors, gloupsThemes } from "@gloups/ui";\n\nconst theme = gloupsThemes[colorScheme];\n// Brand accent: gloupsColors.metricBlue\n// Body text: theme.ink',
        paragraphs: [
          "Choose semantic roles for UI and brand colors for intentional accents. Buttons follow the device appearance by default. The catalog switch previews both themes without changing device settings.",
        ],
        title: "Apply the theme",
      },
    ],
  },
  name: "Getting started",
  parameters: {
    catalogDescription:
      "Run the catalog, import a component, and choose the right tokens.",
  },
};

export const Contributing: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Implement shared presentation in packages/ui/src. Keep navigation, account state, network calls, and storage in the application. Reuse tokens from tokens.ts; avoid introducing a second palette in component styles.",
          "Add stories under .rnstorybook/stories/components/<function>. Use Components/<Function>/<Component> titles. Add an Overview with usage and accessibility guidance, a Playground with controls, then focused feature stories. Put realistic compositions under Recipes.",
        ],
        title: "Add a component or improve a story",
      },
      {
        code: "bun run check\nbun run typecheck\nbun run ui:test:web\nbun run test:mobile:unit\nbun run storybook:build",
        paragraphs: [
          "Check both appearances on iOS and Android. Review loading, disabled states, large text, long labels, VoiceOver, and TalkBack. Keep fixtures deterministic and independent of the backend.",
        ],
        title: "Verify the change",
      },
      {
        code: "bun run changeset",
        paragraphs: [
          "Record user-visible shared-package changes in a Changeset. Include the affected stories and verification in the review. The packages are private; versioning does not publish them to npm.",
        ],
        title: "Submit for review",
      },
    ],
  },
  parameters: {
    catalogDescription:
      "Keep the catalog useful as the component library grows.",
  },
};

export const Changelog: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Imported the original Gloups brand palette and semantic themes from design/colors.ts at c7892216d1f97a138d4f9b2249f987742489be74.",
          "The shared Button supports native SwiftUI and Material controls, three emphasis levels, destructive actions, loading feedback, disabled states, content sizing, and both appearances.",
          "The catalog is organized into Welcome, Foundations, Components, and Recipes. Button documentation starts with Overview and Playground, followed by feature states.",
        ],
        title: "Unreleased",
      },
      {
        paragraphs: [
          "Changesets records pending shared-package changes. When a version is cut, move its shipped changes into the package changelog. Keep this page focused on changes that affect component consumers.",
        ],
        title: "Versioning",
      },
    ],
  },
  parameters: {
    catalogDescription:
      "What changed in the shared UI and how releases are recorded.",
  },
};
