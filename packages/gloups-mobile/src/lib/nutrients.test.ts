import type { AdditiveRisk } from "@gloups/contracts";

import type { Product } from "@/store/product";

import { productRows } from "./nutrients";

const withAdditives = (...risks: [string, AdditiveRisk][]) =>
  ({
    additiveFacts: risks.map(([code, risk]) => ({
      code,
      name: code,
      risk,
      adi: null,
      sourceUrl: null,
    })),
    novaGroup: null,
    nutrients: [],
    organic: false,
  }) as unknown as Product;

const additives = (product: Product) =>
  productRows(product).find((row) => row.key === "additives");

describe("the additive row", () => {
  it("is clear only when every verdict was read and none is flagged", () => {
    expect(
      additives(withAdditives(["e330", "none"], ["e322", "unknown"]))
    ).toMatchObject({
      detail: "Aucun signalé par l'EFSA",
      level: "SANS ALERTE",
      tone: "good",
    });
  });

  it("says it is unchecked when no verdict could be read", () => {
    expect(additives(withAdditives(["e471", "unread"]))).toMatchObject({
      detail: "Non vérifié auprès de l'EFSA",
      level: "NON VÉRIFIÉ",
      tone: "watch",
    });
  });

  it("never calls the rest clear when only some were read", () => {
    expect(
      additives(
        withAdditives(["e330", "none"], ["e471", "unread"], ["e472", "unread"])
      )
    ).toMatchObject({
      detail: "Aucun signalé par l'EFSA, 2 non vérifiés",
      level: "NON VÉRIFIÉ",
    });
  });

  it("still names a flagged additive, and counts the unchecked ones", () => {
    expect(
      additives(withAdditives(["e250", "high"], ["e471", "unread"]))
    ).toMatchObject({
      detail: "E250 signalé par l'EFSA, 1 non vérifié",
      level: "À SURVEILLER",
      tone: "bad",
    });
  });
});
