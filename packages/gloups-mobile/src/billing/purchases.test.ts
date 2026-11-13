import { getPurchasesBridge, setPurchasesBridge } from "./purchases";
import type { PurchasesBridge } from "./purchases";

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
