import {
  appleHealthMovementSamplesSchema,
  appleHealthSleepSamplesSchema,
} from "@gloups/contracts";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

interface AppleHealthNative {
  isAvailable: () => boolean;
  readMovement: (
    startsAt: string,
    endsAt: string
  ) => Promise<ReturnType<typeof appleHealthMovementSamplesSchema.parse>>;
  readRecentSleep: () => Promise<
    ReturnType<typeof appleHealthSleepSamplesSchema.parse>
  >;
  requestMovementAccess: () => Promise<void>;
  requestSleepAccess: () => Promise<void>;
}

const native =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<AppleHealthNative>("GloupsAppleHealth")
    : null;

export const appleHealth = native?.isAvailable()
  ? {
      readMovement: async (window: { startsAt: string; endsAt: string }) =>
        appleHealthMovementSamplesSchema.parse(
          await native.readMovement(window.startsAt, window.endsAt)
        ),
      readSleep: async () =>
        appleHealthSleepSamplesSchema.parse(await native.readRecentSleep()),
      requestMovementAccess: () => native.requestMovementAccess(),
      requestSleepAccess: () => native.requestSleepAccess(),
    }
  : null;
