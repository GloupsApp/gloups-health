import type { AppleHealthBatch } from "@gloups/contracts";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import { z } from "zod";

export type HealthStream = AppleHealthBatch["stream"];

const changes = z.discriminatedUnion("state", [
  z.object({ state: z.literal("expired") }),
  z.object({
    added: z.array(z.unknown()),
    anchor: z.string(),
    hasMore: z.boolean(),
    removed: z.array(z.uuid()),
    state: z.literal("changes"),
  }),
]);

interface AppleHealthNative {
  isAvailable: () => boolean;
  readChanges: (
    stream: HealthStream,
    since: string,
    anchor: string | null,
    recovering: boolean
  ) => Promise<z.input<typeof changes>>;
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
        anchor: string | null,
        recovering: boolean
      ) =>
        changes.parse(
          await native.readChanges(stream, since, anchor, recovering)
        ),
      requestAccess: (streams: readonly HealthStream[]) =>
        native.requestAccess(streams),
    }
  : null;
