# Gloups theme

`@gloups/ui` holds the Gloups palette. `@gloups/ui/tokens` exports it as
TypeScript, and `@gloups/ui/web-theme.css` turns it into the Tailwind theme the
web app and the landing page read.

## Tokens

[`src/tokens.ts`](src/tokens.ts) ports the original palette and semantic
themes from a fixed revision of the
[Gloups design file](https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts).

| Export                                                                                | Use                                                      |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `gloupsColors`                                                                        | Named brand colors such as Metric Blue                   |
| `gloupsThemes.light`, `gloupsThemes.dark`                                             | Semantic roles such as `background`, `ink`, and `danger` |
| `gloupsGradients`, `gloupsPageThemes`, `gloupsPageGradientColors`, `gloupsCardThemes` | Sunrise backgrounds and cards                            |

Use semantic roles for interface colors and brand colors for accents.
Maintain 4.5:1 contrast for normal text. For a theme sync, update source
provenance, run the web contrast checks, and inspect both appearances.

## Web theme

[`scripts/web-theme.ts`](scripts/web-theme.ts) writes
[`src/web-theme.css`](src/web-theme.css) from the tokens. Run it after a token
change:

```sh
bun run --filter @gloups/ui theme:web
```

## Design references

The health coach mockups of November 2026 drew on an export of 2,064 iOS
screens from four apps: recovery coaching, wearable recovery, nutrition
tracking, and general health with a coach. The export stays out of Git. New
screens follow these patterns from that review:

- Show missing data as a grey `--` with the reason and how to get it, never
  as 0. A baseline still being learned says how many nights remain.
- Give each trend its value, a one-word status, a small chart with the personal
  range, a period selector, the average, the change from the previous period,
  one sentence of explanation, and the data source.
- Break a score into factors, each a bar against its personal range.
- Confirm a saved entry with a toast that offers undo. Ask follow-up questions
  only after an answer that calls for them.
- Collect several foods in a basket that stays open and saves once. Run photo
  analysis in the background, then let the user check each item.
- During a workout, keep one full-width main action, show the next step and
  last time's result, and put pause and abandon in a sheet.
- Make every coach proposal cite the facts it used, show before and after, and
  wait for an explicit accept. An applied action can be undone.
- Show the last sync time and move from catching up to up to date.

Leave out streaks, badges, leaderboards, opaque scores, sales on the Today
screen, goals changed without acceptance, and training advice by cycle phase.

## Build and verify

```sh
bun run --filter @gloups/ui build
bun run ui:test:web
```

The tests check that the web theme matches the tokens, defines every color for
both schemes, and keeps 4.5:1 contrast for the semantic text pairs.
