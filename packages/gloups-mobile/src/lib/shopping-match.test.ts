import type { ShoppingItem } from "@gloups/contracts";

import { matchingItem } from "./shopping-match";

const item = (name: string, checked = false): ShoppingItem => ({
  id: name,
  name,
  quantity: null,
  checked,
  plannedMealId: null,
  plannedDate: null,
  usedFor: null,
  batchId: null,
  alternative: null,
});

describe("matchingItem", () => {
  const list = [
    item("Cabillaud"),
    item("Riz basmati"),
    item("Haricots verts surgelés"),
  ];

  it("finds the line a packaged product answers", () => {
    expect(matchingItem("Filet de cabillaud MSC 2x130g", list)?.name).toBe(
      "Cabillaud"
    );
    expect(matchingItem("Riz basmati Taureau Ailé 1kg", list)?.name).toBe(
      "Riz basmati"
    );
  });

  it("ignores accents and case", () => {
    expect(matchingItem("HARICOTS VERTS EXTRA-FINS SURGELÉS", list)?.name).toBe(
      "Haricots verts surgelés"
    );
  });

  it("says nothing when the product is not on the list", () => {
    expect(matchingItem("Muesli chocolat noisette", list)).toBeNull();
  });

  it("leaves out what is already ticked", () => {
    expect(
      matchingItem("Filet de cabillaud", [item("Cabillaud", true)])
    ).toBeNull();
  });

  it("does not match on a word that means nothing", () => {
    expect(
      matchingItem("Yaourt nature bio", [item("Filet de poulet")])
    ).toBeNull();
  });
});

describe("matchingItem, in English", () => {
  const list = [item("Cod"), item("Basmati rice"), item("Frozen green beans")];

  it("finds the line a packaged product answers", () => {
    expect(matchingItem("Cod fillets MSC 2x130g", list)?.name).toBe("Cod");
    expect(matchingItem("Organic basmati rice 1kg", list)?.name).toBe(
      "Basmati rice"
    );
  });

  it("does not match on a word that means nothing", () => {
    expect(
      matchingItem("The fresh organic plain yogurt", [
        item("Fresh chicken fillets"),
      ])
    ).toBeNull();
    expect(
      matchingItem("Sliced bread with seeds", [item("Sliced ham")])
    ).toBeNull();
  });

  it("keeps tea apart from the English article", () => {
    expect(matchingItem("Thé vert bio", [item("Thé")])?.name).toBe("Thé");
    expect(matchingItem("The green tea", [item("Thé")])).toBeNull();
  });
});
