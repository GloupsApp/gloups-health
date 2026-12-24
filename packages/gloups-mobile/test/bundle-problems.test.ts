import { expect, it } from "@effect/vitest";

import { problems, SIZE_BUDGET } from "../scripts/bundle-problems.ts";

const app = { bytes: 900_000, map: '{"sources":["node_modules/effect/x.js"]}' };
const react = '{"sources":["node_modules/react/index.js"]}';
const sentry = '{"sources":["node_modules/@sentry/core/index.js"]}';
const control = { bytes: 2_000_000, map: `${react}${sentry}` };

it("accepts a bundle without them, whose control holds both", () => {
  expect(problems({ app, control, release: true })).toStrictEqual([]);
});

it("refuses React in the app, and names where to look", () => {
  const found = problems({
    app: { ...app, map: react },
    control,
    release: true,
  });

  expect(found).toStrictEqual(["React is in the bundle"]);
});

it("refuses Sentry's JavaScript in the app", () => {
  expect(
    problems({ app: { ...app, map: sentry }, control, release: true })
  ).toStrictEqual(["Sentry's JavaScript is in the bundle"]);
});

it("finds React inside a pre-bundle, which names its files in comments", () => {
  const map =
    '{"sources":["main.ios.js"],"sourcesContent":["//#region ../../node_modules/react/cjs/react.production.js"]}';

  expect(
    problems({ app: { ...app, map }, control, release: true })
  ).toHaveLength(1);
});

it("does not take React Native for React", () => {
  const map = '{"sources":["node_modules/react-native/index.js"]}';

  expect(
    problems({ app: { ...app, map }, control, release: true })
  ).toStrictEqual([]);
});

it("refuses to pass when the control lacks either", () => {
  expect(problems({ app, control: app, release: true })).toStrictEqual([
    "React is not in the control bundle, so this check proves nothing",
    "Sentry's JavaScript is not in the control bundle, so this check proves nothing",
  ]);
});

it("holds a release, and only a release, to the size budget", () => {
  const heavy = { ...app, bytes: SIZE_BUDGET + 1 };

  expect(problems({ app: heavy, control, release: true })).toHaveLength(1);
  expect(problems({ app: heavy, control, release: false })).toStrictEqual([]);
});
