import { expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { troubleOf } from "../../src/days/day.ts";

it.each([
  ["Unknown", "network"],
  ["TimedOut", "server"],
  ["Rejected", "unknown"],
] as const)("a day that ends as %s is told as %s", (_tag, trouble) => {
  const failed = AsyncResult.failure(Cause.fail({ _tag }));
  expect(troubleOf(failed)).toBe(trouble);
  // It is being asked for again: nothing is wrong yet.
  expect(troubleOf(AsyncResult.waiting(failed))).toBeNull();
});
