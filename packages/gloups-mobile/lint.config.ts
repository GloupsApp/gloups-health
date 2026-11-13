import react from "ultracite/oxlint/react";
import { defineConfig } from "vite-plus";

// The mobile app keeps its upstream style, so it gets only the React rules.
export default defineConfig({
  lint: {
    ...react,
    env: { browser: true, node: false },
    ignorePatterns: ["android/**", "dist/**", "ios/**", "node_modules/**"],
    rules: {
      ...react.rules,
      // Upstream style declares components as functions.
      "react/function-component-definition": "off",
      // The app does not run the React Compiler, so its unsupported syntax is fine.
      "react/todo": "off",
    },
  },
});
