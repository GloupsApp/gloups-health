/**
 * Writes src/web-theme.css, the Tailwind theme of my.gloups.app, from
 * src/tokens.ts. CSS cannot import TypeScript; a test fails while it is stale.
 */
import path from "node:path";

import { web } from "../src/tokens";

type Scheme = keyof typeof web;

const variables = (scheme: Scheme) => {
  const theme = web[scheme];

  return {
    accent: theme.accent,
    "accent-foreground": theme.ink,
    background: theme.background,
    border: theme.border,
    card: theme.card,
    "card-foreground": theme.ink,
    destructive: theme.danger,
    "destructive-foreground": theme.onPrimary,
    foreground: theme.ink,
    input: theme.border,
    "muted-foreground": theme.muted,
    page: theme.page,
    primary: theme.primary,
    "primary-foreground": theme.onPrimary,
    ring: theme.focus,
    secondary: theme.accent,
  };
};

const root = (scheme: Scheme) => {
  const { pageFrom, pageTo } = web[scheme];

  return `:root {\n${[
    ...Object.entries(variables(scheme)).map(
      ([name, value]) => `  --${name}: ${value};`
    ),
    `  --page-gradient: linear-gradient(180deg, ${pageFrom}, ${pageTo});`,
  ].join("\n")}\n}`;
};

export const css = `${[
  "/* Written by scripts/themes.ts from src/tokens.ts. Do not edit. */",
  root("light"),
  `@media (prefers-color-scheme: dark) {\n${root("dark").replaceAll(/^/gmu, "  ")}\n}`,
  `@theme inline {\n${Object.keys(variables("light"))
    .map((name) => `  --color-${name}: var(--${name});`)
    .join("\n")}\n  --radius: 1rem;\n}`,
].join("\n\n")}\n`;

if (import.meta.main) {
  await Bun.write(path.resolve(import.meta.dir, "../src/web-theme.css"), css);
}
