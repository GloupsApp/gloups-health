import Constants from "expo-constants";
import { Platform } from "react-native";
import type NativePurchases from "react-native-purchases";

import { currentUserId } from "@/api/client";

export interface PurchaseOutcome {
  status: "purchased" | "cancelled" | "unavailable" | "failed";
}

export interface PurchasesBridge {
  configure: (apiKey: string, appUserId: string) => Promise<void>;
  purchaseMonthly: () => Promise<PurchaseOutcome>;
  restore: () => Promise<boolean>;
  /** The monthly price as the store writes it for this person, currency included; null when not offered. */
  monthlyPrice: () => Promise<string | null>;
  /** Where the store lets the person change or end the subscription; null before any purchase. */
  managementUrl: () => Promise<string | null>;
}

let bridge: PurchasesBridge | null | undefined;

export const setPurchasesBridge = (next: PurchasesBridge | null): void => {
  bridge = next;
};

export const apiKey = (): string | null => {
  // The app config's `extra` holds any value; the app config sets both keys as text.
  const { revenueCatKey, revenueCatAndroidKey } =
    Constants.expoConfig?.extra ?? {};

  const key: string | undefined =
    Platform.OS === "android" ? revenueCatAndroidKey : revenueCatKey;

  return key !== undefined && key.length > 0 ? key : null;
};

let configuring: Promise<boolean> | null = null;

/** Configures this bridge once; a failure is retried on the next call. */
const configureOnce = (purchases: PurchasesBridge | null): Promise<boolean> => {
  if (configuring !== null) {
    return configuring;
  }

  const key = apiKey();

  if (purchases === null || key === null) {
    return Promise.resolve(false);
  }

  configuring = (async () => {
    try {
      await purchases.configure(key, await currentUserId());

      return true;
    } catch {
      configuring = null;

      return false;
    }
  })();

  return configuring;
};

/** The part of RevenueCat the bridge calls, so a test can stand in for it. */
export type NativePurchasesApi = Pick<
  typeof NativePurchases,
  | "configure"
  | "getCustomerInfo"
  | "getOfferings"
  | "logIn"
  | "purchasePackage"
  | "restorePurchases"
>;

export const nativeBridge = (
  Purchases: NativePurchasesApi
): PurchasesBridge => {
  let configured = false;

  const native: PurchasesBridge = {
    // RevenueCat is configured once per launch; a later account logs in to it.
    configure: async (key, appUserId) => {
      if (configured) {
        await Purchases.logIn(appUserId);

        return;
      }

      Purchases.configure({ apiKey: key, appUserID: appUserId });
      configured = true;
    },
    managementUrl: async () => {
      if (!(await configureOnce(native))) {
        return null;
      }

      try {
        const info = await Purchases.getCustomerInfo();

        return info.managementURL;
      } catch {
        return null;
      }
    },
    monthlyPrice: async () => {
      if (!(await configureOnce(native))) {
        return null;
      }

      try {
        const offerings = await Purchases.getOfferings();

        return offerings.current?.monthly?.product.priceString ?? null;
      } catch {
        return null;
      }
    },
    purchaseMonthly: async () => {
      if (!(await configureOnce(native))) {
        return { status: "unavailable" };
      }

      try {
        // Inside the try: offerings that fail to load fail the purchase, rather
        // than leaving the paywall's button spinning.
        const offerings = await Purchases.getOfferings();
        const monthly = offerings.current?.monthly;

        if (!monthly) {
          return { status: "unavailable" };
        }

        await Purchases.purchasePackage(monthly);

        return { status: "purchased" };
      } catch (error) {
        // RevenueCat rejects a purchase the person backed out of with this flag set.
        const cancelled =
          error instanceof Object &&
          "userCancelled" in error &&
          error.userCancelled === true;

        return { status: cancelled ? "cancelled" : "failed" };
      }
    },
    restore: async () => {
      if (!(await configureOnce(native))) {
        throw new Error("purchases_unavailable");
      }

      await Purchases.restorePurchases();

      return true;
    },
  };

  return native;
};

const loadNativeBridge = (): PurchasesBridge | null => {
  try {
    // Resolved lazily: the module only exists in a native build.
    // SAFETY: require is untyped; react-native-purchases' default export is
    // the Purchases class its own type declarations describe.
    const loaded = require("react-native-purchases") as {
      default: typeof NativePurchases;
    };

    bridge = nativeBridge(loaded.default);

    return bridge;
  } catch {
    return null;
  }
};

/**
 * RevenueCat needs a native build and a key to do anything, so the bridge is
 * optional and the paywall degrades to an explanation rather than a button
 * that lies. Call initPurchases before using it.
 */
export const getPurchasesBridge = (): PurchasesBridge | null => {
  if (bridge !== undefined) {
    return bridge;
  }

  return apiKey() === null ? null : loadNativeBridge();
};

/**
 * Configures RevenueCat once, under the server's id for this person: the
 * webhook reads app_user_id to know whom a purchase unlocks. Needs a session,
 * so it waits for one; a failure is retried on the next call.
 */
export const initPurchases = (): Promise<boolean> => {
  if (configuring !== null) {
    return configuring;
  }

  return configureOnce(getPurchasesBridge());
};

/**
 * Another account on this phone: the next initPurchases names it to RevenueCat,
 * or a purchase would unlock the account that signed out.
 */
export const purchasesChangeHands = (): void => {
  configuring = null;
};
