# Gloups landing page

A static Astro site for the public Gloups landing page.

```sh
nx run @gloups/front:dev
nx run @gloups/front:typecheck
nx run @gloups/front:build
```

## Layout

- [`src/pages/index.astro`](src/pages/index.astro) holds the document shell.
- `src/components/` holds one component per section.
- [`src/data/landing.ts`](src/data/landing.ts) holds product chapters and FAQ copy.
- [`src/scripts/motion.ts`](src/scripts/motion.ts) holds the GSAP scroll animation and Lenis.
- [`src/scripts/nav.ts`](src/scripts/nav.ts) drives the navbar and mobile menu.
- [`src/scripts/logo.ts`](src/scripts/logo.ts) brings the navbar mark to life.
- [`src/scripts/landing.ts`](src/scripts/landing.ts) drives the FAQ and the email form.
- `public/media/` holds static assets. Record sources in the
  [media credits](public/media/SOURCES.md).

## Colors

[`src/data/theme.ts`](src/data/theme.ts) turns the `@gloups/ui/tokens` palette
into CSS variables. Keep literal colors out of
[`landing.css`](src/styles/landing.css). Use a variable, or `color-mix()` for
tints and transparency.

## Search and answer engines

[`src/data/site.ts`](src/data/site.ts) holds the title, description, and share
image. [`src/data/seo.ts`](src/data/seo.ts) builds the JSON-LD and `llms.txt`
from the same data the page renders, so the FAQ markup can't drift from the
visible FAQ. Update `updated` in `site.ts` when the copy changes.

Keep structured data to what's true today. Add `offers` once a store listing has
a price, and never add ratings before real ones exist. Back new health or privacy
copy with the product: the coach prompt and the API's privacy page are the sources.

[`public/_headers`](public/_headers) sets cache rules, keeps preview
`workers.dev` addresses out of search results, stops other sites from framing
the page, and has browsers come back over HTTPS only. Cloudflare drops a rule
with two wildcards without a word, so name the parts of a host (`:worker`);
`nx run @gloups/front:test` checks it. The file holds no content
security policy, because Astro writes inline scripts and styles. Production
deploys as an assets-only Cloudflare Worker through `Cloudflare.Website.Astro`
in [`alchemy.run.ts`](../../alchemy.run.ts).

## Privacy policy

[`src/data/privacy.ts`](src/data/privacy.ts) holds the policy served at `/privacy`.
Update it in the same pull request as any new provider, data type, or retention
period. The app links here, and the API's `/privacy` redirects here for older builds.

## Terms, support, and account deletion

[`src/data/terms.ts`](src/data/terms.ts) holds the terms served at `/terms`.
[`src/data/help.ts`](src/data/help.ts) holds `/support` and `/delete-account`.
The store listings link to all three. The app does not link to `/terms`: its
paywall and settings open Apple's standard licence.
Keep the button names these pages quote in step with the app's English strings, and
change them in the same pull request as the plan, the free allowance, or what an
erase removes. [`legal-page.astro`](src/components/legal-page.astro) renders
these pages and the privacy policy.

## Links

[`src/data/links.ts`](src/data/links.ts) holds the nav destinations. Docs, iOS,
and Android point at the page until the real URLs exist.

## Glass

`--glass-filter`, `--glass-tint`, and `--glass-edge` in `landing.css` come from
fitting CSS to pixels of a native glass material rendered on a device simulator,
over the hero poster and a warm photo. The platform publishes no values, so
re-measure against a native render rather than tuning by eye. Keep dark text on
this material: it stays bright over any backdrop.

The fit covers the resting material only. It leaves out edge refraction, adaptive
tint, and motion highlights.

## Motion

The navbar mark is a small creature: "gloups" is the sound of a gulp, so it spits
out its name on load and swallows it when the nav collapses. `logo.ts` rebuilds
the path every frame from a `Creature` state, so tween that state rather than the
SVG.

GSAP ScrollTrigger scrubs the CSS variables that pinned sections read, so the
choreography stays in `landing.css`. Add `data-split` for a masked line reveal
and `data-reveal` for a fade-up.

Every motion path needs a `prefers-reduced-motion` fallback. Register animation
inside `gsap.matchMedia()` so it reverts with the preference. Update selectors in
`motion.ts` and `landing.css` together. Use `--ease` for new transitions.

The FAQ animates through `.is-expanded` rather than `open`, because WebKit
hides `<details>` content as soon as `open` is removed.
