import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import type { OxlintConfig } from "vite-plus/lint";

const config = {
  env: { browser: false, node: true },
  extends: [core, antiSlop],
  ignorePatterns: [...(core.ignorePatterns ?? []), "**/.blume"],
  settings: {},
} satisfies OxlintConfig;

export default config;
