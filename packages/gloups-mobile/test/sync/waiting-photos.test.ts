import { expect, it } from "@effect/vitest";
import { PhotoFiles } from "@gloups/client/photos";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as Files from "../../src/native/services/Files.ts";
import * as WaitingPhotos from "../../src/sync/WaitingPhotos.ts";
import { answers } from "./journal.ts";

const bytes = new Uint8Array([1, 2, 3]);

it.effect("a photo waits under its name, wherever the camera left it", () => {
  const entries = new Map([["file:///cache/shot.jpg", bytes]]);

  return Effect.gen(function* () {
    const photos = yield* PhotoFiles;
    yield* WaitingPhotos.keepPhoto("p-1.jpg", {
      from: "file:///cache/shot.jpg",
    });
    yield* WaitingPhotos.keepPhoto("p-2.jpg", { bytes });
    expect([...entries.keys()]).toStrictEqual([
      "file:///documents/pending/p-1.jpg",
      "file:///documents/pending/p-2.jpg",
    ]);

    yield* photos.read("p-1.jpg").pipe(answers(bytes));
    yield* photos.remove("p-1.jpg");
    yield* photos.read("p-1.jpg").pipe(
      Effect.flip,
      Effect.map(({ _tag: tag }) => tag),
      answers("PhotoUnreadable")
    );
    yield* photos.removeAll;
    expect(entries.size).toBe(0);
  }).pipe(
    Effect.provide(
      WaitingPhotos.layer.pipe(Layer.provideMerge(Files.layerTest({ entries })))
    )
  );
});
