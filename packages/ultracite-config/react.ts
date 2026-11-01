import base from "@gloups/ultracite-config/oxlint/base";
import react from "ultracite/oxlint/react";
import type { OxlintConfig } from "vite-plus/lint";

const config = {
  env: { browser: true, node: false },
  extends: [base, react],
  ignorePatterns: base.ignorePatterns,
  settings: base.settings,
} satisfies OxlintConfig;

export default config;
