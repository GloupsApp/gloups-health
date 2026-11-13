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
      // Native modules that exist only in a device build load lazily, so tests
      // and the other platform never touch them.
      {
        files: [
          "packages/gloups-mobile/src/billing/purchases.ts",
          "packages/gloups-mobile/src/health/bridge.ts",
        ],
        rules: { "node/global-require": "off", "unicorn/prefer-module": "off" },
      },
      // XMLHttpRequest and setTimeout only take callbacks, and Hermes is not known
      // to ship Promise.withResolvers.
      {
        files: [
          "packages/gloups-mobile/src/api/sse.ts",
          "packages/gloups-mobile/src/lib/pause.ts",
        ],
        rules: { "promise/avoid-new": "off" },
      },
      // Reanimated loads its native initializer by a relative path, which the
      // Jest module mapper cannot replace with a test build.
      {
        files: ["packages/gloups-mobile/jest.setup.js"],
        rules: { "anti-slop/no-module-mocking": "off" },
      },
    ],
    settings: base.settings,
  },
  staged: {
    "*": "vp check --fix --deny-warnings",
  },
});
