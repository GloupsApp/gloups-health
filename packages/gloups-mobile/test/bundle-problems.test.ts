import { expect, it } from "@effect/vitest";

import { problems, SIZE_BUDGET } from "../scripts/bundle-problems.ts";

const app = { bytes: 900_000, map: '{"sources":["node_modules/effect/x.js"]}' };
const react = {
  bytes: 2_000_000,
  map: '{"sources":["node_modules/react/index.js"]}',
};

it("accepts a bundle without React, whose control holds it", () => {
  expect(problems({ app, control: react, release: true })).toStrictEqual([]);
});

it("refuses React in the app, and names where to look", () => {
  const found = problems({
    app: { ...app, map: react.map },
    control: react,
    release: true,
  });

  expect(found).toStrictEqual(["React is in the bundle"]);
});

it("finds React inside a pre-bundle, which names its files in comments", () => {
  const map =
    '{"sources":["main.ios.js"],"sourcesContent":["//#region ../../node_modules/react/cjs/react.production.js"]}';

  expect(
    problems({ app: { ...app, map }, control: react, release: true })
  ).toHaveLength(1);
});

it("does not take React Native for React", () => {
  const map = '{"sources":["node_modules/react-native/index.js"]}';

  expect(
    problems({ app: { ...app, map }, control: react, release: true })
  ).toStrictEqual([]);
});

it("refuses to pass when the control finds no React", () => {
  expect(problems({ app, control: app, release: true })).toStrictEqual([
    "the control bundle holds no React, so this check proves nothing",
  ]);
});

it("holds a release, and only a release, to the size budget", () => {
  const heavy = { ...app, bytes: SIZE_BUDGET + 1 };

  expect(problems({ app: heavy, control: react, release: true })).toHaveLength(
    1
  );
  expect(
    problems({ app: heavy, control: react, release: false })
  ).toStrictEqual([]);
});
