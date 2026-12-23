import { EdgeApi, PhotoWidth } from "@gloups/contracts";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

/** Where a photo is, and the session that opens it. */
export const PhotoSource = Schema.Struct({
  uri: Schema.String,
  authorization: Schema.Redacted(Schema.String),
});
export type PhotoSource = typeof PhotoSource.Type;

/** What an image of the kit loads: the phone fetches it by itself. */
export const imageOf = ({ authorization, uri }: PhotoSource) => ({
  headers: { authorization: Redacted.value(authorization) },
  uri,
});

/** A phone draws three pixels to a point, at most. */
const PIXELS = 3;

/** The smallest copy the server keeps that covers `size` points, or the largest. */
export const widthFor = (size: number): PhotoWidth =>
  Arr.findFirst(
    PhotoWidth.literals,
    (width) => Number(width) >= size * PIXELS
  ).pipe(Option.getOrElse(() => Arr.lastNonEmpty(PhotoWidth.literals)));

/**
 * Says where the photo stored under `key` is, whole without a `width`. A photo
 * is behind the same session as its meal, so this reads the session each time.
 * Null when there is none.
 */
export class FindPhoto extends Command.Service<FindPhoto>()("cards/FindPhoto", {
  args: { key: Schema.String, width: Schema.optional(PhotoWidth) },
  success: Schema.NullOr(PhotoSource),
}) {
  static readonly layer = ({
    baseUrl,
    token,
  }: {
    /** The API's address, such as `https://api.gloups.app`. */
    readonly baseUrl: string;
    readonly token: Effect.Effect<Redacted.Redacted | null>;
  }) => {
    const { photos } = HttpApiClient.urlBuilder(EdgeApi, { baseUrl });

    return this.toLayer(({ key, width }) =>
      Effect.map(token, (session) =>
        session === null
          ? null
          : {
              authorization: Redacted.make(`Bearer ${Redacted.value(session)}`),
              uri: photos.read({
                query: { key, ...(width !== undefined && { width }) },
              }),
            }
      )
    );
  };
}
