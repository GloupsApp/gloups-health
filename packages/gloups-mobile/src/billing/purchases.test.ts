import { getPurchasesBridge, setPurchasesBridge } from "./purchases";
import type { PurchasesBridge } from "./purchases";

const stub: PurchasesBridge = {
  configure: async () => undefined,
  managementUrl: async () => null,
  monthlyPrice: async () => "4,99 €",
  purchaseMonthly: async () => ({ status: "purchased" }),
  restore: async () => true,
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
