import type { PostHogOptions } from "posthog-react-native";
import { z } from "zod";

export const productScreenSchema = z.enum([
  "account",
  "verified",
  "reset-password",
  "auth-complete",
]);

export type ProductScreen = z.infer<typeof productScreenSchema>;

export const productAnalyticsContextSchema = z.object({
  environment: z.enum(["production", "test"]),
  platform: z.enum(["ios", "android"]),
  release: z.string().regex(/^[\w.+-]{1,64}$/u),
});

export type ProductAnalyticsContext = z.infer<
  typeof productAnalyticsContextSchema
>;

const screenInput = z.object({ $screen_name: productScreenSchema });

const eventEnvelope = z.object({
  event: z.literal("$screen"),
  timestamp: z.date(),
  uuid: z.uuid(),
});

export const productScreenPropertiesSchema =
  productAnalyticsContextSchema.extend({
    $geoip_disable: z.literal(true),
    $process_person_profile: z.literal(false),
    $screen_name: productScreenSchema,
    analytics_source: z.literal("react-native"),
    service: z.literal("gloups-mobile"),
  });

export const productQueuedEventSchema = eventEnvelope.extend({
  properties: productScreenPropertiesSchema,
});

type ProductCapture = Parameters<
  Exclude<NonNullable<PostHogOptions["before_send"]>, unknown[]>
>[0];

export const sanitizeProductCapture = (
  event: ProductCapture,
  context: ProductAnalyticsContext
) => {
  const envelope = eventEnvelope.safeParse(event);
  const screen = screenInput.safeParse(event.properties);

  if (!envelope.success || !screen.success) {
    return null;
  }

  return {
    ...envelope.data,
    properties: {
      ...screen.data,
      $geoip_disable: true,
      $process_person_profile: false,
      analytics_source: "react-native",
      environment: context.environment,
      platform: context.platform,
      release: context.release,
      service: "gloups-mobile",
    },
  };
};
