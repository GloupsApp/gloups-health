import { CameraView } from "expo-camera";
import { forwardRef, memo, useImperativeHandle, useRef } from "react";
import type { ForwardedRef } from "react";
import { Platform } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { DepthCameraView } from "../../modules/depth-camera";
import type { DepthCameraRef, DepthShot } from "../../modules/depth-camera";

export type { DepthShot } from "../../modules/depth-camera";

export interface PlateCameraRef {
  takePicture: () => Promise<DepthShot | null>;
}

interface PlateCameraProps {
  style: StyleProp<ViewStyle>;
  onBarcode: (data: string) => void;
  onDistance?: (distanceCm: number) => void;
}

const PlateCameraView = (
  { style, onBarcode, onDistance }: PlateCameraProps,
  ref: ForwardedRef<PlateCameraRef>
) => {
  const native = useRef<DepthCameraRef>(null);
  const plain = useRef<CameraView>(null);

  useImperativeHandle(ref, () => ({
    takePicture: async () => {
      if (Platform.OS === "ios") {
        if (native.current === null) {
          return null;
        }

        return native.current.takePicture();
      }

      const shot = await plain.current?.takePictureAsync({
        quality: 1,
        skipProcessing: true,
      });

      return shot ? { depth: null, uri: shot.uri } : null;
    },
  }));

  if (Platform.OS === "ios") {
    return (
      <DepthCameraView
        ref={native}
        style={style}
        onBarcode={({ nativeEvent }) => onBarcode(nativeEvent.data)}
        onDistance={({ nativeEvent }) => onDistance?.(nativeEvent.distanceCm)}
      />
    );
  }

  return (
    <CameraView
      ref={plain}
      style={style}
      facing="back"
      barcodeScannerSettings={{
        barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"],
      }}
      onBarcodeScanned={({ data }) => onBarcode(data)}
    />
  );
};

/**
 * One camera for the screen to talk to. On an iPhone it is the native one,
 * which also reads the LiDAR; anywhere else it is the ordinary camera and the
 * shot simply carries no measurement. Memoised: the native view must not be
 * redrawn by the screen around it, so callers pass stable props.
 */
export const PlateCamera = memo(forwardRef(PlateCameraView));
