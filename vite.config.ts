import react from "ultracite/oxlint/react";
import { defineConfig } from "vite-plus";

import base from "./packages/gloups-shared/config/ultracite/base.ts";
import fmt from "./packages/gloups-shared/config/ultracite/format.ts";

export default defineConfig({
  fmt,
  lint: {
    env: base.env,
    extends: [base],
    ignorePatterns: base.ignorePatterns,
    // Keep compiler checks in `bun run typecheck`, including every workspace's
    // source, test, generated-code, and Storybook projects.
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
          "packages/gloups-shared/observability/mobile/**",
          "packages/gloups-ui/**",
        ],
      },
      {
        files: [
          "packages/gloups-server/src/main.ts",
          "packages/gloups-server/src/**/*.module.ts",
        ],
        rules: {
          "typescript/no-extraneous-class": [
            "error",
            { allowWithDecorator: true },
          ],
        },
      },
      {
        files: ["packages/gloups-e2e/api/**/*.ts"],
        rules: {
          "eslint/no-await-in-loop": "off",
          "unicorn/no-await-expression-member": "off",
        },
      },
    ],
    settings: base.settings,
  },
  staged: {
    "*": "vp check --fix --deny-warnings",
  },
});
