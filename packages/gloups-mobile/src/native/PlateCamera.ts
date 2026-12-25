// The cameras: ours on an iPhone, which also measures the plate where it can,
// and Expo's on Android and to read barcodes alone.
import * as Native from "@effect/ui-native/Native";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Renderer from "effect/ui/Renderer";

import { call, callView, expoView } from "./Expo.ts";
import { installed } from "./view.ts";

/** What a shot comes back with. */
export const Shot = Schema.Struct({
  uri: Schema.String,
  /**
   * What the sensor read at the plate: how far it was, and how wide the
   * picture is at that distance. A plain camera knows neither.
   */
  depth: Schema.NullOr(
    Schema.Struct({
      distanceCm: Schema.Finite,
      frameWidthCm: Schema.Finite,
    })
  ),
});
export type Shot = typeof Shot.Type;

interface Barcode {
  readonly data: string;
}

interface CameraProps {
  readonly barcodeScannerEnabled?: boolean;
  readonly barcodeScannerSettings?: {
    readonly barcodeTypes: readonly string[];
  };
  readonly facing?: "back";
  readonly mode?: "picture";
}

// Ours says `barcode`, Expo's `barcodeScanned`.
interface CameraEvents {
  readonly barcode: Barcode;
  readonly barcodeScanned: Barcode;
  readonly distance: { readonly distanceCm: number };
}

const depthCamera = expoView<CameraProps, CameraEvents>("DepthCamera");
const expoCamera = expoView<CameraProps, CameraEvents>("ExpoCamera");

/** Only iPhones have the module, so it tells the platforms apart. */
const measures = (): boolean => installed("DepthCamera") !== undefined;

/**
 * Reads barcodes from the back camera. It says the same code again for as long
 * as it sees it. Show it only once the camera is allowed.
 */
export const BarcodeCamera = <Msg>(
  h: Native.H<Msg>,
  options: { readonly onBarcode: (data: string) => Msg }
) =>
  expoCamera(h)
    .props({
      barcodeScannerEnabled: true,
      barcodeScannerSettings: {
        barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"],
      },
      facing: "back",
      mode: "picture",
    })
    .on("barcodeScanned", ({ data }) => options.onBarcode(data));

/**
 * The camera a plate is taken with: a {@link BarcodeCamera} that
 * {@link takePicture} works on. On an iPhone with the sensor on, `onDistance`
 * tells how far the middle of the picture is, twice a second.
 */
export const PlateCamera = <Msg>(
  h: Native.H<Msg>,
  options: {
    readonly onBarcode: (data: string) => Msg;
    readonly onDistance: (distanceCm: number) => Msg;
  }
) =>
  measures()
    ? depthCamera(h)
        .on("barcode", ({ data }) => options.onBarcode(data))
        .on("distance", ({ distanceCm }) => options.onDistance(distanceCm))
    : BarcodeCamera(h, options);

/** Takes the picture of the {@link PlateCamera} that `camera` refers to. */
export const takePicture = Effect.fn("takePicture")(function* (
  camera: Renderer.Ref<NativeNode>
): Effect.fn.Return<Shot, Native.DeviceError, Renderer.Refs> {
  const refs = yield* Renderer.Refs;
  const node = yield* refs.lookup(camera);

  if (Option.isNone(node)) {
    return yield* new Native.DeviceError({
      module: "PlateCamera",
      method: "takePicture",
      cause: "no camera on screen",
    });
  }

  if (measures()) {
    return yield* callView<Shot>("DepthCamera", "takePicture", node.value);
  }

  // Native turns the picture upright; processing it here only takes longer.
  const { uri } = yield* callView<{ readonly uri: string }>(
    "ExpoCamera",
    "takePicture",
    node.value,
    { quality: 1, skipProcessing: true }
  );

  return { depth: null, uri };
});

interface Permission {
  readonly granted: boolean;
  readonly status: "granted" | "denied" | "undetermined";
  /** Once false, only the system's settings can allow the camera. */
  readonly canAskAgain: boolean;
}

interface PermissionModule {
  readonly getCameraPermissionsAsync: () => Promise<Permission>;
  readonly requestCameraPermissionsAsync: () => Promise<Permission>;
}

/** Whether the camera is allowed, without asking. */
export const permission: Effect.Effect<Permission, Native.DeviceError> = call(
  "ExpoCamera",
  "getCameraPermissionsAsync",
  (module: PermissionModule) => module.getCameraPermissionsAsync()
);

/** Asks for the camera. A refusal is an answer, not a failure. */
export const requestPermission: Effect.Effect<Permission, Native.DeviceError> =
  call(
    "ExpoCamera",
    "requestCameraPermissionsAsync",
    (module: PermissionModule) => module.requestCameraPermissionsAsync()
  );
