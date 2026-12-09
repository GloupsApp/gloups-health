import { defineConfig } from "vite-plus";

// Effect-native packages are checked by `@effect/tsgo` (`effect-tsgo oxlint`).
const effectServerPackages = [
  "packages/gloups-server/**",
  "packages/gloups-shared/contracts/**",
];

const generatedIgnorePatterns = [
  "**/node_modules",
  "**/.git",
  "**/dist",
  "**/build",
  "**/out",
  "**/.alchemy",
  "**/.astro",
  "**/_astro",
  "**/.blume",
  "**/.cache",
  "**/.expo",
  "**/.expo-shared",
  "**/.husky/_",
  "**/.local",
  "**/.nx",
  "**/.vite",
  "**/coverage",
  "**/android/build",
  "**/ios/build",
  "**/DerivedData/**/*",
  "**/bun.lock",
  "**/bun.lockb",
  "**/*.d.ts.map",
  "**/*.gen.*",
  "**/*.generated.*",
  "**/worker-configuration.d.ts",
];

export default defineConfig({
  fmt: {
    arrowParens: "always",
    bracketSameLine: false,
    bracketSpacing: true,
    endOfLine: "lf",
    ignorePatterns: [...generatedIgnorePatterns, ...effectServerPackages],
    jsxSingleQuote: false,
    printWidth: 80,
    proseWrap: "preserve",
    quoteProps: "as-needed",
    semi: true,
    singleQuote: false,
    sortImports: {
      ignoreCase: true,
      newlinesBetween: true,
      order: "asc",
    },
    sortPackageJson: true,
    sortTailwindcss: {
      functions: ["buttonClass", "clsx", "cn", "cva", "tw"],
    },
    tabWidth: 2,
    trailingComma: "es5",
    useTabs: false,
  },
  lint: {
    categories: {
      correctness: "error",
      suspicious: "error",
    },
    env: { browser: false, node: true },
    ignorePatterns: [...generatedIgnorePatterns, ...effectServerPackages],
    // Keep compiler checks in `bun run typecheck`.
    options: {
      denyWarnings: true,
      reportUnusedDisableDirectives: "error",
      typeAware: false,
      typeCheck: false,
    },
    overrides: [
      {
        env: { browser: true, node: false },
        files: ["packages/gloups-mobile/**", "packages/gloups-ui/**"],
        plugins: ["react", "jsx-a11y"],
        rules: {
          "jsx-a11y/no-autofocus": "off",
          "react/react-in-jsx-scope": "off",
        },
      },
      {
        env: { browser: true, node: false },
        files: ["packages/gloups-web/**", "packages/gloups-front/**"],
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
      // The Hermes build the app ships has no Array.prototype.toSorted, so the
      // one helper that sorts a copy does it in place.
      {
        files: ["packages/gloups-mobile/src/lib/sorted.ts"],
        rules: { "unicorn/no-array-sort": "off" },
      },
    ],
    plugins: [
      "eslint",
      "typescript",
      "unicorn",
      "oxc",
      "import",
      "node",
      "promise",
    ],
    rules: {
      // Side-effect imports (CSS, Expo/gesture-handler shims) are intentional.
      "import/no-unassigned-import": "off",
    },
  },
  staged: {
    "*": "vp check --fix --deny-warnings",
  },
});
