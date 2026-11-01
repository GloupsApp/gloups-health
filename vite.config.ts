import fmt from "@gloups/ultracite-config/oxfmt";
import base from "@gloups/ultracite-config/oxlint/base";
import react from "ultracite/oxlint/react";
import { defineConfig } from "vite-plus";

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
          "apps/mobile/**",
          "packages/mobile-observability/**",
          "packages/ui/**",
        ],
      },
      {
        files: ["apps/api/src/main.ts", "apps/api/src/**/*.module.ts"],
        rules: {
          "typescript/no-extraneous-class": [
            "error",
            { allowWithDecorator: true },
          ],
        },
      },
      {
        files: ["e2e/api/**/*.ts"],
        rules: {
          "eslint/no-await-in-loop": "off",
          "unicorn/no-await-expression-member": "off",
        },
      },
    ],
    settings: base.settings,
  },
  run: {
    cache: { scripts: false, tasks: true },
  },
  staged: {
    "*": "vp check --fix --deny-warnings",
  },
});
