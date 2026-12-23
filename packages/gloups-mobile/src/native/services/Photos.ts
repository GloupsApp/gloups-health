import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { expo, type NativeError } from "./Module.ts";

/** About a megapixel: what the model reads, and no more to send. */
const MAX_PIXELS = 1_150_000;

export class Photos extends Context.Service<
  Photos,
  {
    /** Opens the phone's own picker. Null when the person closed it. */
    readonly pick: Effect.Effect<string | null, NativeError>;
    /** Writes a JPEG of about a megapixel to the cache, and says where. */
    readonly shrink: (uri: string) => Effect.Effect<string, NativeError>;
  }
>()("@gloups/mobile/native/services/Photos") {}

interface ExponentImagePicker {
  readonly launchImageLibraryAsync: (options: {
    readonly mediaTypes: readonly ["images"];
    readonly quality: 1;
  }) => Promise<{
    readonly canceled: boolean;
    readonly assets: readonly { readonly uri: string }[] | null;
  }>;
}

/** Native keeps the pixels of these until they are released. */
interface Releasable {
  readonly release: () => void;
}

interface NativeImage extends Releasable {
  readonly width: number;
  readonly height: number;
  readonly saveAsync: (options: {
    readonly compress: number;
    readonly format: "jpeg";
  }) => Promise<{ readonly uri: string }>;
}

interface NativeContext extends Releasable {
  readonly resize: (size: { readonly width: number }) => unknown;
  readonly renderAsync: () => Promise<NativeImage>;
}

interface ExpoImageManipulator {
  readonly manipulate: (source: string | NativeImage) => NativeContext;
}

const picker = expo<ExponentImagePicker>("ExponentImagePicker");

const images = expo<ExpoImageManipulator>("ExpoImageManipulator");

const releasing = <A extends Releasable, E>(acquire: Effect.Effect<A, E>) =>
  Effect.acquireRelease(acquire, (held) => Effect.sync(() => held.release()));

/** The picture at `source`, no wider than `width` when it is given. */
const render = Effect.fnUntraced(function* (
  source: string | NativeImage,
  width?: number
) {
  const context = yield* releasing(
    images("manipulate", (native) => native.manipulate(source))
  );

  if (width !== undefined) {
    yield* images("resize", () => void context.resize({ width }));
  }

  return yield* releasing(images("render", () => context.renderAsync()));
});

const shrink = Effect.fnUntraced(function* (uri: string) {
  const original = yield* render(uri);
  const scale = Math.sqrt(MAX_PIXELS / (original.width * original.height));
  const small =
    scale < 1
      ? yield* render(original, Math.round(original.width * scale))
      : original;

  const saved = yield* images("save", () =>
    small.saveAsync({ compress: 0.8, format: "jpeg" })
  );

  return saved.uri;
}, Effect.scoped);

export const layer = Layer.succeed(
  Photos,
  Photos.of({
    pick: Effect.map(
      picker("pick", (native) =>
        native.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 })
      ),
      ({ canceled, assets }) => (canceled ? null : (assets?.[0]?.uri ?? null))
    ),
    shrink,
  })
);

/** Picks `picked`, and shrinks nothing, for a test. */
export const layerTest = (picked: string | null): Layer.Layer<Photos> =>
  Layer.succeed(
    Photos,
    Photos.of({ pick: Effect.succeed(picked), shrink: Effect.succeed })
  );
