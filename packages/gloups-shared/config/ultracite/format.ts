import ultracite from "ultracite/oxfmt";
import type { OxfmtConfig } from "vite-plus/fmt";

const config = {
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    "**/.blume",
    "**/.husky/_",
  ],
  proseWrap: "preserve",
} satisfies OxfmtConfig;

export default config;
