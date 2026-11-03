import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import {
  decodeHealthDelta,
  decodeHealthReplacement,
} from "./apple-health-pages";
import type { AppleHealthNativePage, HealthStream } from "./apple-health-pages";

export type { HealthStream } from "./apple-health-pages";

interface AppleHealthNative {
  isAvailable: () => boolean;
  readChanges: (
    stream: HealthStream,
    since: string,
    anchor: string | null,
    recovering: boolean
  ) => Promise<AppleHealthNativePage>;
  requestAccess: (streams: readonly HealthStream[]) => Promise<void>;
}

const native =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<AppleHealthNative>("GloupsAppleHealth")
    : null;

export const appleHealth = native?.isAvailable()
  ? {
      readChanges: async (
        stream: HealthStream,
        since: string,
        anchor: string | null
      ) =>
        decodeHealthDelta(
          stream,
          await native.readChanges(stream, since, anchor, false)
        ),
      recoverChanges: async (stream: HealthStream, since: string) =>
        decodeHealthReplacement(
          stream,
          await native.readChanges(stream, since, null, true)
        ),
      requestAccess: (streams: readonly HealthStream[]) =>
        native.requestAccess(streams),
    }
  : null;
