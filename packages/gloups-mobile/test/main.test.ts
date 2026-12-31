import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

// Without it, or after another module, the app dies on the first refusal from
// native, and only a phone shows it.
it.effect("the entry imports the boot module before anything else", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    const main = yield* path.fromFileUrl(
      new URL("../src/main.ts", import.meta.url)
    );

    const source = yield* fs.readFileString(main);

    expect(/^import\b.*$/mu.exec(source)?.[0]).toBe(
      'import "./native/runtime.ts";'
    );
  }).pipe(Effect.provide(NodeServices.layer))
);
