import {
  appleHealthMovementSamplesSchema,
  appleHealthSleepSamplesSchema,
  appleHealthWorkoutSamplesSchema,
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
  readWorkouts: (
    startsAt: string,
    endsAt: string
  ) => Promise<ReturnType<typeof appleHealthWorkoutSamplesSchema.parse>>;
  requestWorkoutAccess: () => Promise<void>;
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
      readWorkouts: async (window: { startsAt: string; endsAt: string }) =>
        appleHealthWorkoutSamplesSchema.parse(
          await native.readWorkouts(window.startsAt, window.endsAt)
        ),
      requestMovementAccess: () => native.requestMovementAccess(),
      requestSleepAccess: () => native.requestSleepAccess(),
      requestWorkoutAccess: () => native.requestWorkoutAccess(),
    }
  : null;
