import type { Progress } from "@gloups/domain/rules/progress";
import * as Num from "effect/Number";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

/** What `progressReport` works out, for a component to take as a prop. */
export const Report = Schema.declare((value: unknown): value is Progress =>
  Predicate.isObject(value)
);

/** What a scale can plausibly read. The server accepts a wider range. */
export const isPlausibleKg = Num.between({ maximum: 350, minimum: 25 });

/** Noon UTC on a calendar day: a place for it on a line of time. */
export const timeOf = (date: string): number =>
  Date.parse(`${date}T12:00:00.000Z`);
