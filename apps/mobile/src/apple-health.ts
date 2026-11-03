import { appleHealthSleepSamplesSchema } from "@gloups/contracts";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

interface AppleHealthNative {
  isAvailable: () => boolean;
  readRecentSleep: () => Promise<
    ReturnType<typeof appleHealthSleepSamplesSchema.parse>
  >;
  requestSleepAccess: () => Promise<void>;
}

const native =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<AppleHealthNative>("GloupsAppleHealth")
    : null;

export const appleHealth = native?.isAvailable()
  ? {
      readSleep: async () =>
        appleHealthSleepSamplesSchema.parse(await native.readRecentSleep()),
      requestSleepAccess: () => native.requestSleepAccess(),
    }
  : null;
