import { dayOf } from "@gloups/domain/Day/Day.id";
import type { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { addDays, DAY_MS } from "@gloups/domain/rules/calendar";
import * as Effect from "effect/Effect";
import * as Component from "effect/ui/Component";

import type { Look } from "../../src/kit/theme.ts";
import { TodayTab } from "../../src/pages/tabs/Today.ts";
import { type Said, say } from "../kit/bench.ts";
import { date, now, profiled, sam } from "../sync/journal.ts";
import { elsewhere, launch } from "./signed-in.ts";

/** A meal of that many days ago. */
export const earlier = ({
  days,
  ...said
}: { readonly days: number } & Partial<LogMeal>) => ({
  day: dayOf(sam, addDays(date, -days)),
  eatenAt: now - days * DAY_MS,
  mealId: `past-${days}`,
  ...said,
});

/** One meal on each of these days ago. */
export const eachOf = ({
  days,
  ...said
}: { readonly days: readonly number[] } & Partial<LogMeal>) =>
  Effect.forEach(days, (one) => elsewhere(earlier({ ...said, days: one })), {
    concurrency: 1,
    discard: true,
  });

/** The tab, over what is kept on that phone. */
export const tabOn = ({
  kept,
  onScreen = true,
}: Pick<Effect.Success<typeof launch>, "kept"> & {
  readonly onScreen?: boolean;
}) => {
  const Tab = Component.provide(TodayTab, kept);

  return (h: Look<Said>) =>
    Tab(h, {
      onEmit: { OpenedKitchen: () => say("kitchen") },
      props: { onScreen },
    });
};

/** Opens today on a phone of someone the server knows this of. */
export const today = <E, R>(known: Effect.Effect<unknown, E, R>) =>
  Effect.gen(function* () {
    const phone = yield* launch;
    yield* profiled();
    yield* known;

    return { ...phone, ...(yield* phone.open(tabOn(phone))) };
  });
