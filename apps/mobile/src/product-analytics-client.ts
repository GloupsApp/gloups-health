import PostHog from "posthog-react-native";

import {
  productQueuedEventSchema,
  sanitizeProductCapture,
} from "./product-analytics-privacy";
import type { ProductAnalyticsContext } from "./product-analytics-privacy";

type QueuedEvent = NonNullable<Parameters<PostHog["capture"]>[1]>;

/** Owns the final wire boundary because before_send cannot change distinct_id. */
export class ProductPostHog extends PostHog {
  constructor(token: string, host: string, context: ProductAnalyticsContext) {
    super(token, {
      before_send: (event) => sanitizeProductCapture(event, context),
      captureAppLifecycleEvents: false,
      capturePushNotificationOpened: false,
      capturePushNotificationSubscriptions: false,
      customAppProperties: {},
      disableGeoip: true,
      disableRemoteFeatureFlags: true,
      disableSurveys: true,
      enablePersistSessionIdAcrossRestart: false,
      enableSessionReplay: false,
      errorTracking: {
        autocapture: false,
        exceptionSteps: { enabled: false },
      },
      fetchRetryCount: 1,
      fetchRetryDelay: 1000,
      flushAt: 20,
      flushInterval: 10_000,
      host,
      logs: { beforeSend: () => null },
      maxBatchSize: 20,
      maxQueueSize: 100,
      persistence: "memory",
      personProfiles: "never",
      preloadFeatureFlags: false,
      rageClickConfig: { enabled: false },
      requestTimeout: 5000,
      sendFeatureFlagEvent: false,
      setDefaultPersonProperties: false,
    });
  }

  protected override processBeforeEnqueue(message: QueuedEvent) {
    const parsed = productQueuedEventSchema.safeParse(
      super.processBeforeEnqueue(message)
    );

    if (!parsed.success) {
      return null;
    }

    const { event, properties, timestamp, uuid } = parsed.data;

    return {
      distinct_id: uuid,
      event,
      properties: {
        ...properties,
        $lib: this.getLibraryId(),
        $lib_version: this.getLibraryVersion(),
      },
      timestamp: timestamp.toISOString(),
      uuid,
    };
  }

  override fetch(
    url: Parameters<PostHog["fetch"]>[0],
    options: Parameters<PostHog["fetch"]>[1]
  ) {
    if (url !== `${this.host}/batch/`) {
      return Promise.reject(new Error("Unsupported analytics destination"));
    }

    const headers = Object.fromEntries(
      Object.entries(options.headers).filter(
        ([name]) => !["authorization", "cookie"].includes(name.toLowerCase())
      )
    );

    return super.fetch(url, { ...options, credentials: "omit", headers });
  }

  protected override async flushAutomatic() {
    try {
      await super.flushAutomatic();
    } catch {
      // Collector errors and response bodies must not reach device logs.
    }
  }

  override async flush() {
    try {
      await super.flush();
    } catch {
      // Background delivery must never change an application outcome.
    }
  }
}
