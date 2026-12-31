// The packaging of a product, as the photo of a meal it was eaten in.
import { ResponseType } from "@effect/ui-native/NativeHttpClient";
import { PhotoFiles } from "@gloups/client/photos";
import { EdgeApi, PhotoBytes } from "@gloups/contracts";
import * as Effect from "effect/Effect";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { Files } from "#native/services/Files";
import { keepPhoto } from "#sync/WaitingPhotos";

import { expo } from "../../app.json";

/** How long a meal waits for the picture of its packaging. It does without. */
const WITHIN = "3 seconds";

const decode = Schema.decodeUnknownEffect(PhotoBytes);

/**
 * Keeps the packaging of a product for the outbox, under the name of a file.
 * Answers whether it came in time.
 */
export const makeKeepPackaging = Effect.gen(function* () {
  const files = yield* Files;
  const waiting = yield* PhotoFiles;
  const { catalogue } = yield* HttpApiClient.make(EdgeApi, {
    baseUrl: expo.extra.apiUrl,
  });

  return (barcode: string, file: string) =>
    catalogue.image({ params: { code: barcode }, query: {} }).pipe(
      Effect.flatMap(Stream.mkUint8Array),
      // By default a phone hands over text, and refuses a picture.
      Effect.provideService(ResponseType, "binary"),
      Effect.timeout(WITHIN),
      // The server would refuse another one, and the meal with it.
      Effect.flatMap(decode),
      Effect.flatMap((bytes) => keepPhoto(file, { bytes })),
      Effect.provideService(Files, files),
      Effect.as(true),
      Effect.onError(() => waiting.remove(file)),
      Effect.orElseSucceed(() => false)
    );
});
