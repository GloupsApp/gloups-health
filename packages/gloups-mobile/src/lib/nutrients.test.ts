import type { AdditiveRisk } from "@gloups/contracts";

import type { Product } from "@/store/product";

import { productRows } from "./nutrients";

const withAdditives = (...risks: [string, AdditiveRisk][]) =>
  ({
    nutrients: [],
    novaGroup: null,
    organic: false,
    additiveFacts: risks.map(([code, risk]) => ({
      code,
      name: code,
      risk,
      adi: null,
      sourceUrl: null,
    })),
  }) as unknown as Product;

const additives = (product: Product) =>
  productRows(product).find((row) => row.key === "additives");

describe("the additive row", () => {
  it("is clear only when every verdict was read and none is flagged", () => {
    expect(
      additives(withAdditives(["e330", "none"], ["e322", "unknown"]))
    ).toMatchObject({
      level: "SANS ALERTE",
      detail: "Aucun signalé par l'EFSA",
      tone: "good",
    });
  });

  it("says it is unchecked when no verdict could be read", () => {
    expect(additives(withAdditives(["e471", "unread"]))).toMatchObject({
      level: "NON VÉRIFIÉ",
      detail: "Non vérifié auprès de l'EFSA",
      tone: "watch",
    });
  });

  it("never calls the rest clear when only some were read", () => {
    expect(
      additives(
        withAdditives(["e330", "none"], ["e471", "unread"], ["e472", "unread"])
      )
    ).toMatchObject({
      level: "NON VÉRIFIÉ",
      detail: "Aucun signalé par l'EFSA, 2 non vérifiés",
    });
  });

  it("still names a flagged additive, and counts the unchecked ones", () => {
    expect(
      additives(withAdditives(["e250", "high"], ["e471", "unread"]))
    ).toMatchObject({
      level: "À SURVEILLER",
      detail: "E250 signalé par l'EFSA, 1 non vérifié",
      tone: "bad",
    });
  });
});
