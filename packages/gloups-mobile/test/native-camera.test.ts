import * as Native from "@effect/ui-native/Native";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Renderer from "effect/ui/Renderer";
import { TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import {
  BarcodeCamera,
  permission,
  PlateCamera,
  requestPermission,
  takePicture,
} from "../src/native/PlateCamera.ts";
import { draw, say } from "./native-views/phone.ts";

const install = (modules: Readonly<Record<string, object>>) => {
  vi.stubGlobal("expo", { modules });
};

/** A camera module whose view answers with what it was called with. */
const camera = (view: string, answer: object) => ({
  ViewPrototypes: {
    [view]: {
      takePicture(this: { nativeTag: number }, ...args: readonly unknown[]) {
        return Promise.resolve({ ...answer, args, tag: this.nativeTag });
      },
    },
  },
});

const plate = Native.ref("plate");

const shoot = (node: Option.Option<NativeNode>) =>
  takePicture(plate).pipe(
    Effect.provideService(Renderer.Refs, {
      lookup: <Node>() =>
        Effect.succeed(node as unknown as Option.Option<Node>),
    })
  );

const mounted = Option.some({ tag: 42 } as NativeNode);

afterEach(() => {
  vi.unstubAllGlobals();
});

layer(TestHost.layer())("the plate camera", (it) => {
  const options = {
    onBarcode: (data: string) => say(`read ${data}`),
    onDistance: (distanceCm: number) => say(distanceCm),
  };

  it.effect("on an iPhone, tells the distance and the barcodes", () =>
    Effect.gen(function* () {
      install({ DepthCamera: {} });
      const phone = yield* draw("ios", (h) => PlateCamera(h, options));
      const view = phone.first("ViewManagerAdapter_DepthCamera");

      yield* phone.fire(view, "topDistance", { distanceCm: 31 });
      const distance = phone.said();
      yield* phone.fire(view, "topBarcode", { data: "3017620422003" });

      expect([distance, phone.said()]).toStrictEqual([
        31,
        "read 3017620422003",
      ]);
    })
  );

  it.effect("on Android, reads the barcodes of food packets", () =>
    Effect.gen(function* () {
      install({ ExpoCamera: {} });
      const phone = yield* draw("android", (h) => PlateCamera(h, options));
      const view = phone.first("ViewManagerAdapter_ExpoCamera");

      yield* phone.fire(view, "topBarcodeScanned", {
        data: "3017620422003",
        type: "ean13",
      });

      expect(view.props).toMatchObject({
        barcodeScannerEnabled: true,
        barcodeScannerSettings: {
          barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"],
        },
        onBarcodeScanned: true,
      });

      expect(phone.said()).toBe("read 3017620422003");
    })
  );

  it.effect("the scanner keeps Expo's camera on an iPhone", () =>
    Effect.gen(function* () {
      install({ DepthCamera: {}, ExpoCamera: {} });
      const phone = yield* draw("ios", (h) => BarcodeCamera(h, options));

      expect(phone.all("ViewManagerAdapter_ExpoCamera")).toHaveLength(1);
    })
  );
});

layer(TestHost.layer())("a picture", (it) => {
  it.effect("an iPhone's shot carries what the sensor read", () =>
    Effect.gen(function* () {
      const depth = { distanceCm: 31, frameWidthCm: 24 };
      install({
        DepthCamera: camera("DepthCamera", { depth, uri: "file:///shot.jpg" }),
      });

      const shot = yield* shoot(mounted);

      expect(shot).toMatchObject({ args: [], depth, tag: 42 });
    })
  );

  it.effect("Android's shot has no measure, and is not processed twice", () =>
    Effect.gen(function* () {
      const takePictureNatively = vi.fn(() =>
        Promise.resolve({ height: 3, uri: "file:///shot.jpg", width: 4 })
      );
      install({
        ExpoCamera: {
          ViewPrototypes: { ExpoCamera: { takePicture: takePictureNatively } },
        },
      });

      const shot = yield* shoot(mounted);

      expect(shot).toStrictEqual({ depth: null, uri: "file:///shot.jpg" });
      expect(takePictureNatively).toHaveBeenCalledWith({
        quality: 1,
        skipProcessing: true,
      });
    })
  );

  it.effect("refuses a shot once the camera has left the screen", () =>
    Effect.gen(function* () {
      const error = yield* shoot(Option.none()).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "DeviceError",
        cause: "no camera on screen",
      });
    })
  );

  it.effect("a refused camera is an answer", () =>
    Effect.gen(function* () {
      const refused = { canAskAgain: false, granted: false };
      install({
        ExpoCamera: {
          getCameraPermissionsAsync: () =>
            Promise.resolve({ canAskAgain: true, granted: false }),
          requestCameraPermissionsAsync: () => Promise.resolve(refused),
        },
      });

      const before = yield* permission;
      const after = yield* requestPermission;

      expect([before.canAskAgain, after]).toStrictEqual([true, refused]);
    })
  );
});
