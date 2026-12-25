# Gloups theme

`@gloups/ui` holds every color, corner, gap and spring Gloups draws with, in one
file: [`src/tokens.ts`](src/tokens.ts).

## Tokens

There are two palettes. The app is cream and orange; my.gloups.app and the
landing page are blue and white, on the brand colors.

| Export                      | Holds                                               | Read by                     |
| --------------------------- | --------------------------------------------------- | --------------------------- |
| `brand`                     | Named brand colors such as Metric Blue              | Landing page, `web`         |
| `web.light`, `web.dark`     | Roles for my.gloups.app such as `ink` and `danger`  | Generated CSS, landing page |
| `app.light`, `app.dark`     | The app's roles                                     | App                         |
| `overlay`                   | The camera and the photo viewer, dark in both modes | App                         |
| `ring`                      | The calorie ring's card, dark in both modes         | App                         |
| `radius`, `space`, `motion` | Corners and gaps in points, springs                 | App                         |

The app and the landing page's [`theme.ts`](../gloups-front/src/data/theme.ts)
import `@gloups/ui/tokens`. my.gloups.app cannot import TypeScript into its
stylesheet, so it imports `@gloups/ui/web-theme.css`, the Tailwind theme written
from `web`.

`brand` comes from a fixed revision of the
[Gloups design file](https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts).
Fonts and text styles stay with each surface, which uses its own font files.

## Change a token

Write a color as `#rrggbb` or `#rrggbbaa`, in lower case: CSS and native styles
both read these. Use roles for the interface and brand colors for accents. Keep
4.5:1 contrast for text and 3:1 for the focus ring, and look at light and dark.

After a change, write [`src/web-theme.css`](src/web-theme.css) again with
[`scripts/themes.ts`](scripts/themes.ts):

```sh
bun run --filter @gloups/ui themes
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

The tests fail when the web theme is stale, when a color takes another form, and
when a text pair or the focus ring loses its contrast.
