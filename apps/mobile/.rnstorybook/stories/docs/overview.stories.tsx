import type { Meta, StoryObj } from "@storybook/react-native";

import { Guide } from "../../components/guide";

const meta = {
  component: Guide,
  parameters: { actions: { disable: true }, controls: { disable: true } },
  title: "Docs Overview",
} satisfies Meta<typeof Guide>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Introduction: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Gloups uses Expo UI's universal components directly through @gloups/ui, alongside the original Gloups theme tokens. The same API selects SwiftUI on iOS and Jetpack Compose on Android; the browser shows the upstream web renderer.",
          "Browse components by function. Examples shows common configurations; Basic exposes editable props and Actions records callbacks. Foundations documents Gloups colors. The catalog uses sample state and needs no account or API.",
        ],
        title: "The Gloups component catalog",
      },
      {
        link: {
          label: "Grafana UI's catalog structure",
          url: "https://github.com/grafana/grafana/tree/main/packages/grafana-ui",
        },
        paragraphs: [
          "The organization follows Grafana UI: documentation first, foundations, then functional component groups with examples and editable stories. These guides use React Native so they also work on devices.",
          "Choose System, Light, or Dark above a story. This updates the catalog and its native Host previews without changing the device setting. Review native controls on both platforms; the browser is a separate renderer.",
        ],
        title: "Find what you need",
      },
      {
        link: {
          label: "Report a component issue",
          url: "https://github.com/GloupsApp/gloups-health/issues",
        },
        paragraphs: [
          "Include the story name, platform, OS version, appearance, reproduction steps, and expected behavior. Keep screenshots and fixtures free of account details and health data.",
        ],
        title: "Maintainers and feedback",
      },
    ],
  },
  parameters: {
    catalogDescription: "Expo's universal API, with Gloups foundations.",
  },
};

export const DesignPrinciples: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Share component names and application behavior while allowing each platform to use its native presentation, shape, typography, and feedback. A web preview does not establish the appearance or accessibility of a native control.",
          "Use the upstream universal API as published. Import from @gloups/ui; keep business logic, navigation, networking, storage, and asynchronous state in the application. Add a shared abstraction only when a concrete product need justifies it.",
        ],
        title: "Native presentation, shared intent",
      },
      {
        paragraphs: [
          "Use the semantic Gloups themes for interface colors and named brand colors for intentional accents. An Expo Host palette seed can produce different native colors across platforms; it is not an exact mapping of every Gloups token.",
          "Give native subtrees an explicit Host and deliberate sizing. Use universal Row and Column inside them. Keep ordinary React Native layouts outside the Host, or use the upstream interop components when mixing renderers.",
        ],
        title: "Clear theme and layout boundaries",
      },
    ],
  },
  name: "Design principles",
};

export const VoiceAndTone: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Use plain, specific language. Name actions with a verb and an object, such as Save changes or Delete entry. Keep one clear primary action in a group and use lower emphasis for alternatives.",
          "Explain the outcome of an action, especially when it removes data. Describe errors with a useful next step. Avoid blame, technical implementation details, and health judgments.",
        ],
        title: "Help people act with confidence",
      },
      {
        paragraphs: [
          "Use short pending labels that explain the work, then announce success or failure nearby. Allow room for translation, long labels, and larger system text instead of shortening meaningful content to fit a fixed width.",
        ],
        title: "Write for changing states",
      },
    ],
  },
  name: "Voice and tone",
};

export const Accessibility: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Provide meaningful visible labels and accessible names for controls. Keep labels, help text, and errors associated with their inputs. Do not rely on color alone to communicate a status or destructive action.",
          "Check touch targets against Gloups' 48-point/dp minimum and button foregrounds against 4.5:1 contrast. Native defaults and palette generation do not replace checking the final screen.",
        ],
        title: "Labels, targets, and contrast",
      },
      {
        paragraphs: [
          "Review light and dark appearance, large system text, long localized labels, focus order, and keyboard behavior on iOS and Android. Verify names, values, disabled states, and results with VoiceOver and TalkBack.",
          "The application owns pending state. Disable actions while repeat activation would be invalid, provide visible progress, and announce the result. Verify dismissal and focus restoration for menus, dialogs, and sheets.",
        ],
        title: "Test the actual interaction",
      },
    ],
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
        code: 'import { Button, Host } from "@gloups/ui";\n\n<Host matchContents>\n  <Button\n    label={isSaving ? "Saving changes…" : "Save changes"}\n    onPress={saveChanges}\n    disabled={isSaving}\n    variant="filled"\n  />\n</Host>',
        link: {
          label: "Expo UI universal API",
          url: "https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/",
        },
        paragraphs: [
          "The package mirrors Expo's universal exports and prop types. Use upstream variants and compose an explicit Host around native controls. The application owns pending state and asynchronous work; Button has no Gloups-specific loading or tone prop.",
        ],
        title: "Use the upstream API",
      },
      {
        code: 'import { gloupsColors, gloupsThemes } from "@gloups/ui";\n\nconst theme = gloupsThemes[colorScheme];\n// Brand accent: gloupsColors.metricBlue\n// Body text: theme.ink',
        paragraphs: [
          "Gloups tokens remain available alongside the upstream components. Apply appearance to the Host rather than adding a colorScheme prop to every control.",
        ],
        title: "Apply the theme",
      },
    ],
  },
  name: "Getting started",
};

export const Contributing: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "Keep @gloups/ui aligned with Expo's universal API. Add catalog coverage for existing upstream exports instead of introducing custom component wrappers. Import through the public package export.",
          "Put stories under .rnstorybook/stories/components/<function> with <Function>/<Component> titles, such as Inputs/Button or Typography/Text. Export Examples before Basic, then focused states. Add an Overview first when a component needs usage guidance.",
          "Reuse the catalog Host and appearance helpers. Keep fixtures deterministic and independent of the backend. Add categories only when they have real stories; components sort alphabetically and stories keep source order.",
        ],
        title: "Improve the catalog",
      },
      {
        code: "bun run check\nbun run typecheck\nbun run ui:test:web\nbun run storybook:build",
        paragraphs: [
          "Review native sizing, interactions, disabled states, long labels, both appearances, VoiceOver, and TalkBack on the actual platforms. Build native apps again after changing native dependencies.",
          "Record meaningful shared-package changes with bun run changeset. Include affected stories and checks in the review; the packages are private and are not published to npm.",
        ],
        title: "Verify and submit",
      },
    ],
  },
};

export const Changelog: Story = {
  args: {
    sections: [
      {
        paragraphs: [
          "The shared package mirrors Expo UI's universal API alongside the original Gloups tokens. Component stories cover upstream primitives with examples and editable Basic stories.",
          "The catalog follows Grafana UI's documentation-first functional categories, using native guides and shared appearance controls. Gloups' former custom Button props are replaced by the upstream API.",
        ],
        title: "Unreleased",
      },
      {
        paragraphs: [
          "Changesets records pending shared-package changes. Keep release notes focused on changes that affect component consumers and link to Expo migration guidance when upstream behavior changes.",
        ],
        title: "Versioning",
      },
    ],
  },
};
