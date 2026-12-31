// The photos of the plates that wait for a network, as files the outbox reads.
import { PhotoFiles, PhotoUnreadable } from "@gloups/client/photos";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { Files } from "#native/services/Files";

/** Where every build has kept them. A backup of the phone holds it. */
const folder = Effect.flatMap(Files, ({ documents }) =>
  Effect.map(documents, (documentsFolder) => `${documentsFolder}pending/`)
);

export const layer = Layer.effect(
  PhotoFiles,
  Effect.gen(function* () {
    const files = yield* Files;
    // Asked each time: an update of the app moves the folder.
    const at = (name: string) =>
      Effect.provideService(folder, Files, files).pipe(
        Effect.map((directory) => `${directory}${name}`)
      );

    return PhotoFiles.of({
      read: (name) =>
        at(name).pipe(
          Effect.flatMap(files.read),
          Effect.mapError(() => PhotoUnreadable.make())
        ),
      remove: (name) =>
        at(name).pipe(Effect.flatMap(files.remove), Effect.ignore),
      removeAll: at("").pipe(Effect.flatMap(files.remove), Effect.ignore),
    });
  })
);

/**
 * Keeps the photo of a plate under `name`, for the `photo` of its write: a file
 * the camera left in the cache, or the photo itself.
 */
export const keepPhoto = Effect.fnUntraced(function* (
  name: string,
  photo: { readonly from: string } | { readonly bytes: Uint8Array }
) {
  const files = yield* Files;
  const directory = yield* folder;
  yield* files.makeDirectory(directory);
  yield* "from" in photo
    ? files.move(photo.from, `${directory}${name}`)
    : files.write(`${directory}${name}`, photo.bytes);
});
