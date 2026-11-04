import react from "ultracite/oxlint/react";
import { defineConfig } from "vite-plus";

import base from "./packages/gloups-shared/config/ultracite/base.ts";
import fmt from "./packages/gloups-shared/config/ultracite/format.ts";

// Keep the Mioum import in its upstream style.
const importedPackages = [
  "packages/gloups-mobile/**",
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
    // Server v2 uses the Effect-aware lint target. The workspace formatter still checks it.
    ignorePatterns: [
      ...base.ignorePatterns,
      ...importedPackages,
      "packages/gloups-server-v2/**",
    ],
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
        files: ["packages/gloups-ui/**"],
      },
    ],
    settings: base.settings,
  },
  staged: {
    "*": "vp check --fix --deny-warnings",
  },
});
