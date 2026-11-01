// Ultracite 8.1 ships these JavaScript presets without declarations. Describe
// only their public ESLint contract; authored composition is checked separately.
declare module "ultracite/eslint/react-native" {
  import type { Linter } from "eslint";

  const profile: readonly Linter.Config[];
  export default profile;
}
