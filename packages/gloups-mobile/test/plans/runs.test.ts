import { expect, layer as suite } from "@effect/vitest";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { KitchenRunId } from "@gloups/domain/Kitchen/KitchenRun.id";
import type { RunState } from "@gloups/domain/Kitchen/KitchenRun.state";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Query from "effect/ui/Query";

import {
  KitchenRuns,
  KitchenRunsLive,
  latestBatchRun,
} from "../../src/plans/runs.ts";
import { eventually } from "../sync/journal.ts";
import { dal } from "./kitchen.ts";

const run = KitchenRunId.make("sam.ideas-1");

const state = (
  status: RunState["status"],
  parts: RunState["parts"] = []
): RunState => ({ attempt: 1, failure: null, parts, status, wish: null });

const idea = { _tag: "Idea", idea: dal } as const;

const connections: RunState[][] = [
  [state("writing"), state("writing", [idea])],
  [],
  [state("done", [idea, idea])],
];

/** A server whose connection breaks after what it has to say, but the last. */
const Breaking = Layer.sync(GloupsApi.Client, () => {
  const left = [...connections];

  return {
    KitchenRunSheet: {
      watch: () =>
        Stream.suspend(() => {
          const said = Stream.map(
            Stream.fromIterable(left.shift() ?? []),
            (one) => ({ cursor: 1, state: one })
          );

          return Stream.concat(
            said,
            left.length === 0 ? Stream.never : Stream.fail("away")
          );
        }),
    },
  } as unknown as (typeof GloupsApi.Client)["Service"];
});

suite(
  KitchenRunsLive.pipe(
    Layer.provideMerge(Layer.merge(Query.layer(), Breaking))
  ),
  { buildPerTest: true }
)("a run that is followed", (it) => {
  it.effect("keeps what was written while the network is gone", () =>
    Effect.gen(function* () {
      const seen: (readonly [string, number, boolean])[] = [];
      yield* KitchenRuns.changes({ run }).pipe(
        Stream.runForEach((result) =>
          Effect.sync(() => {
            if (AsyncResult.isSuccess(result)) {
              const { parts, status } = result.value;
              seen.push([status, parts.length, result.waiting]);
            }
          })
        ),
        Effect.forkScoped
      );
      const last = Effect.sync(() => seen.at(-1));

      yield* eventually(last, ["writing", 1, true]);
      yield* TestClock.adjust("5 seconds");
      yield* eventually(last, ["writing", 1, true]);
      yield* TestClock.adjust("5 seconds");
      yield* eventually(last, ["done", 2, false]);
    })
  );

  it("is found again among all those of the kitchen", () => {
    const runs = Arr.map(
      ["batch-1", "week-2", "batch-3", "ideas-4"],
      (name) => `sam.${name}`
    );
    expect(latestBatchRun(runs)).toBe("sam.batch-3");
    expect(latestBatchRun(["sam.week-2"])).toBeNull();
  });
});
