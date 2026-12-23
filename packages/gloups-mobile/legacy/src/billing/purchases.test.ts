import { writeSession } from "@/api/session";

import {
  getPurchasesBridge,
  nativeBridge,
  setPurchasesBridge,
} from "./purchases";
import type { NativePurchasesApi, PurchasesBridge } from "./purchases";

// A build with a store key, so the bridge gets as far as the store.
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: { revenueCatAndroidKey: "test_key", revenueCatKey: "test_key" },
    },
  },
}));

const stub: PurchasesBridge = {
  configure: () => Promise.resolve(),
  managementUrl: () => Promise.resolve(null),
  monthlyPrice: () => Promise.resolve("4,99 €"),
  purchaseMonthly: () => Promise.resolve({ status: "purchased" }),
  restore: () => Promise.resolve(true),
};

describe("getPurchasesBridge", () => {
  afterEach(() => setPurchasesBridge(null));

  it("hands back whatever was set", () => {
    setPurchasesBridge(stub);
    expect(getPurchasesBridge()).toBe(stub);
  });

  it("returns nothing when no store is wired", () => {
    setPurchasesBridge(null);
    expect(getPurchasesBridge()).toBeNull();
  });
});

/** RevenueCat standing in, with only what a test names doing anything. */
const purchases = (
  overrides: Partial<NativePurchasesApi>
): NativePurchasesApi => ({
  configure: jest.fn(),
  getCustomerInfo: jest.fn(),
  getOfferings: jest.fn(),
  logIn: jest.fn(),
  purchasePackage: jest.fn(),
  restorePurchases: jest.fn(),
  ...overrides,
});

describe("purchaseMonthly", () => {
  beforeEach(() =>
    writeSession({ email: "", token: "token", userId: "user-under-test" })
  );

  it("fails, rather than throwing, when the offerings do not load", async () => {
    const purchasePackage = jest.fn();
    const bridge = nativeBridge(
      purchases({
        getOfferings: () => Promise.reject(new Error("offline")),
        purchasePackage,
      })
    );

    await expect(bridge.purchaseMonthly()).resolves.toEqual({
      status: "failed",
    });
    expect(purchasePackage).not.toHaveBeenCalled();
  });
});
