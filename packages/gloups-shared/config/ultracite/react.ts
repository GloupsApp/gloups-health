import react from "ultracite/oxlint/react";
import type { OxlintConfig } from "vite-plus/lint";

import base from "./base.ts";

const config = {
  env: { browser: true, node: false },
  extends: [base, react],
  ignorePatterns: base.ignorePatterns,
  settings: base.settings,
} satisfies OxlintConfig;

export default config;
