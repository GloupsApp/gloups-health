import next from "ultracite/oxlint/next";
import react from "ultracite/oxlint/react";
import { defineConfig } from "vite-plus";

import base from "./packages/gloups-shared/config/ultracite/base.ts";
import fmt from "./packages/gloups-shared/config/ultracite/format.ts";

// Keep the Gloups imports in their upstream style.
const importedPackages = [
  "packages/gloups-server/**",
  "packages/gloups-shared/contracts/**",
];

export default defineConfig({
  fmt: {
    ...fmt,
    ignorePatterns: [...fmt.ignorePatterns, ...importedPackages],
  },
  lint: {
    env: base.env,
    extends: [base],
    ignorePatterns: [...base.ignorePatterns, ...importedPackages],
    // Keep compiler checks in `bun run typecheck`.
    options: {
      ...base.options,
      denyWarnings: true,
      typeAware: false,
      typeCheck: false,
    },
    overrides: [
      {
        ...react,
        env: { browser: true, node: false },
        files: [
          "packages/gloups-mobile/**",
          "packages/gloups-ui/**",
          "packages/gloups-web/**",
        ],
      },
      {
        ...next,
        files: ["packages/gloups-web/**"],
      },
    ],
    settings: base.settings,
  },
  staged: {
    "*": "vp check --fix --deny-warnings",
  },
});
