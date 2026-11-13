import Constants from "expo-constants";
import { Platform } from "react-native";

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

export function setPurchasesBridge(next: PurchasesBridge | null): void {
  bridge = next;
}

/**
 * RevenueCat needs a native build and a key to do anything, so the bridge is
 * optional and the paywall degrades to an explanation rather than a button
 * that lies. Call initPurchases before using it.
 */
export function getPurchasesBridge(): PurchasesBridge | null {
  if (bridge !== undefined) {
    return bridge;
  }
  return apiKey() === null ? null : loadNativeBridge();
}

export function apiKey(): string | null {
  const { revenueCatKey, revenueCatAndroidKey } =
    Constants.expoConfig?.extra ?? {};

  const key = (
    Platform.OS === "android" ? revenueCatAndroidKey : revenueCatKey
  ) as string | undefined;

  return key !== undefined && key.length > 0 ? key : null;
}

let configuring: Promise<boolean> | null = null;

/**
 * Configures RevenueCat once, under the server's id for this person: the
 * webhook reads app_user_id to know whom a purchase unlocks. Needs a session,
 * so it waits for one; a failure is retried on the next call.
 */
export function initPurchases(): Promise<boolean> {
  if (configuring !== null) {
    return configuring;
  }
  const purchases = getPurchasesBridge();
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
}

/**
 * Another account on this phone: the next initPurchases names it to RevenueCat,
 * or a purchase would unlock the account that signed out.
 */
export function purchasesChangeHands(): void {
  configuring = null;
}

interface NativePackage {
  product: { priceString: string };
}

interface NativePurchases {
  configure: (options: { apiKey: string; appUserID: string }) => void;
  logIn: (appUserID: string) => Promise<unknown>;
  getOfferings: () => Promise<{
    current?: { monthly?: NativePackage | null } | null;
  }>;
  purchasePackage: (pkg: NativePackage) => Promise<unknown>;
  restorePurchases: () => Promise<unknown>;
  getCustomerInfo: () => Promise<{ managementURL: string | null }>;
}

function loadNativeBridge(): PurchasesBridge | null {
  try {
    // Resolved lazily: the module only exists in a native build.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Purchases = (
      require("react-native-purchases") as { default: NativePurchases }
    ).default;

    let configured = false;
    bridge = {
      // RevenueCat is configured once per launch; a later account logs in to it.
      configure: async (key, appUserId) => {
        if (configured) {
          await Purchases.logIn(appUserId);

          return;
        }

        Purchases.configure({ apiKey: key, appUserID: appUserId });
        configured = true;
      },
      purchaseMonthly: async () => {
        if (!(await initPurchases())) {
          return { status: "unavailable" };
        }
        const monthly = (await Purchases.getOfferings()).current?.monthly;

        if (!monthly) {
          return { status: "unavailable" };
        }

        try {
          await Purchases.purchasePackage(monthly);

          return { status: "purchased" };
        } catch (error) {
          const cancelled =
            (error as { userCancelled?: boolean }).userCancelled === true;

          return { status: cancelled ? "cancelled" : "failed" };
        }
      },
      restore: async () => {
        if (!(await initPurchases())) {
          throw new Error("purchases_unavailable");
        }
        await Purchases.restorePurchases();

        return true;
      },
      monthlyPrice: async () => {
        if (!(await initPurchases())) {
          return null;
        }
        try {
          return (
            (await Purchases.getOfferings()).current?.monthly?.product
              .priceString ?? null
          );
        } catch {
          return null;
        }
      },
      managementUrl: async () => {
        if (!(await initPurchases())) {
          return null;
        }
        try {
          return (await Purchases.getCustomerInfo()).managementURL;
        } catch {
          return null;
        }
      },
    };

    return bridge;
  } catch {
    return null;
  }
}
