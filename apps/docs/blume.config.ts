import { defineConfig } from "blume";

export default defineConfig({
  content: { include: [], root: "pages" },
  deployment: { site: "https://gloups.app" },
  description:
    "Meals, water, and a little perspective. Meet Gloups, your everyday health coach in the making.",
  title: "Gloups",
});
