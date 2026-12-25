import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import { AppRoute, presentationOf } from "../src/routes.ts";

const arrivalOf = (path: string) =>
  AppRoute.parse(path).pipe(
    Option.map((route) => {
      const { animation, presentation } = presentationOf(route);

      return animation === undefined
        ? presentation
        : `${presentation}, ${animation}`;
    }),
    Option.getOrNull
  );

// Reminders already on a phone, and links already shared, hold these paths.
it.each([
  ["push", ["/", "/history", "/batch/session"]],
  [
    "push, fade",
    ["/welcome", "/sign-in?mode=sign-in", "/consent", "/onboarding"],
  ],
  [
    "fullScreenModal, fade",
    ["/camera", "/camera?date=2026-12-23", "/scanner?mode=shop", "/photo/m1"],
  ],
  [
    "modal",
    [
      "/activity",
      "/batch",
      "/coach?ask=Why",
      "/courses",
      "/day/2026-12-23",
      "/log?q=an+apple",
      "/macro/protein",
      "/manual",
      "/meal/m1",
      "/nutrient/salt",
      "/paywall?reason=low",
      "/product?barcode=3017620422003",
      "/products",
      "/session",
      "/settings/agents",
      "/settings/favorites",
      "/settings/health",
      "/settings/kitchen",
      "/settings/offline",
      "/settings/profile",
      "/sources",
      "/week",
      "/weight",
    ],
  ],
])("shows as %s what it always did", (arrival, paths) => {
  expect(Arr.map(paths, arrivalOf)).toStrictEqual(
    Arr.map(paths, () => arrival)
  );
});

it("opens nothing for a day that is not one, or no product", () => {
  expect(
    Arr.map(["/day/yesterday", "/product", "/nowhere"], arrivalOf)
  ).toStrictEqual([null, null, null]);
});

it("keeps the photos of a meal in order", () => {
  const href = AppRoute.Photo.href({
    params: { id: "m1" },
    search: { photos: ["p/m1/0.jpg", "p/m1/1.jpg"] },
  });

  expect(Option.getOrNull(AppRoute.parse(href))).toMatchObject({
    params: { id: "m1" },
    search: { photos: ["p/m1/0.jpg", "p/m1/1.jpg"] },
  });
});
