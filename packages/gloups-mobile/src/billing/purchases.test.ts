import {
  getPurchasesBridge,
  setPurchasesBridge,
  type PurchasesBridge,
} from "./purchases";

const stub: PurchasesBridge = {
  configure: async () => undefined,
  purchaseMonthly: async () => ({ status: "purchased" }),
  restore: async () => true,
  monthlyPrice: async () => "4,99 €",
  managementUrl: async () => null,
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
