export const site = {
  description:
    "Gloups is a calm health app in development. Log meals by photo or barcode, track water, and ask Gloop, a coach that reads your diary. Get early access.",
  email: "hello@gloups.app",
  name: "Gloups",
  shareDescription: "A calmer home for meals, water, and your everyday habits.",
  shareImage: {
    alt: "Gloups: a little care, every day.",
    height: 630,
    path: "/media/og-card.jpg",
    width: 1200,
  },
  summary:
    "Gloups is a mobile health app for keeping a food diary, tracking water, and talking things through with Gloop, its AI coach.",
  tagline: "A little care, every day.",
  title: "Gloups — Food diary, water tracker and everyday health coach",
  // Change this when the page copy changes. Search engines only trust lastmod
  // while it stays accurate, so don't derive it from the build date.
  updated: "2026-11-12",
  url: "https://gloups.app/",
} as const;

export const absoluteUrl = (path: string): string =>
  new URL(path, site.url).href;
