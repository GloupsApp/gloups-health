import { requireNativeView } from "expo";
import type { ComponentType, RefObject } from "react";
import type { ViewProps } from "react-native";

/**
 * What a shot comes back with. The depth is what the LiDAR measured at the
 * plate: how far it was, and how wide the frame is at that distance, which
 * is the one thing a plain photo can never say.
 */
export interface DepthShot {
  uri: string;
  depth: { distanceCm: number; frameWidthCm: number } | null;
}

export interface DepthCameraRef {
  takePicture: () => Promise<DepthShot>;
}

export interface DepthCameraProps extends ViewProps {
  ref?: RefObject<DepthCameraRef | null>;
  onBarcode?: (event: { nativeEvent: { data: string } }) => void;
  /** Twice a second while aiming: how far the middle of the frame is. */
  onDistance?: (event: { nativeEvent: { distanceCm: number } }) => void;
}

export const DepthCameraView: ComponentType<DepthCameraProps> =
  requireNativeView("DepthCamera");
