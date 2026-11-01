import { z } from "zod";

import { ProductPostHog } from "./product-analytics-client";
import {
  productAnalyticsContextSchema,
  productScreenSchema,
} from "./product-analytics-privacy";
import type { ProductScreen } from "./product-analytics-privacy";

export interface ProductAnalyticsOptions {
  enabled: boolean;
  environment: "production" | "test";
  host?: string | undefined;
  platform: string;
  release: string;
  token?: string | undefined;
}

const configuration = productAnalyticsContextSchema.extend({
  host: z.url(),
  token: z.string().min(1),
});

const configured = (options: ProductAnalyticsOptions) => {
  const parsed = configuration.safeParse(options);

  if (!options.enabled || !parsed.success) {
    return;
  }

  const url = new URL(parsed.data.host);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

  const secure =
    url.protocol === "https:" ||
    (parsed.data.environment === "test" &&
      loopback &&
      url.protocol === "http:");

  if (
    !secure ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    return;
  }

  return { ...parsed.data, host: url.origin };
};

export const createProductAnalytics = (options: ProductAnalyticsOptions) => {
  const settings = configured(options);
  let client: ProductPostHog | undefined;

  if (settings) {
    try {
      client = new ProductPostHog(settings.token, settings.host, settings);
    } catch {
      // Optional product analytics must never prevent the app from starting.
    }
  }

  return {
    captureScreen: (screen: ProductScreen) => {
      const parsed = productScreenSchema.safeParse(screen);

      if (parsed.success) {
        try {
          void client?.screen(parsed.data).catch(() => {
            // Navigation must remain independent of analytics delivery.
          });
        } catch {
          // Invalid SDK state must never interrupt navigation.
        }
      }
    },
    flush: async () => {
      await client?.flush();
    },
  };
};
