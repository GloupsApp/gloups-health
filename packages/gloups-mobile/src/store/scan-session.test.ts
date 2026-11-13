import { byScore } from "./scan-session";
import type { ScannedProduct } from "./scan-session";

const product = (barcode: string, value: number | null): ScannedProduct => ({
  barcode,
  brand: null,
  imageUrl: null,
  kcalPer100: 100,
  name: `Produit ${barcode}`,
  nutriscoreGrade: null,
  score:
    value === null
      ? null
      : {
          value,
          band: "good",
          nutrition: 0,
          additives: 0,
          processing: 0,
          organic: 0,
          cappedBy: null,
        },
});

describe("byScore", () => {
  it("puts the best of the session first", () => {
    const sorted = byScore([
      product("a", 21),
      product("b", 96),
      product("c", 62),
    ]);

    expect(sorted.map((one) => one.barcode)).toEqual(["b", "c", "a"]);
  });

  it("sends a product with no rating to the end rather than dropping it", () => {
    const sorted = byScore([product("a", null), product("b", 21)]);
    expect(sorted.map((one) => one.barcode)).toEqual(["b", "a"]);
  });
});
