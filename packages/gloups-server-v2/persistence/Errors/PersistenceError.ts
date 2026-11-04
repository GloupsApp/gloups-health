import { Data } from "effect";

export class PersistenceError extends Data.TaggedError("PersistenceError")<{
  readonly cause: unknown;
}> {}
