import type { Screen } from "e2e";

export const companionTabs =
  (screen: Screen, platform: string) => (name: "Today" | "Settings") =>
    platform === "ios"
      ? screen.getByTestId(`home-${name.toLowerCase()}-tab`)
      : screen.getByLabel(name, { exact: true }).last();
