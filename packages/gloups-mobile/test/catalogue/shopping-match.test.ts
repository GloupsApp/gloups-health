import { expect, it } from "@effect/vitest";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import { describe } from "vitest";

import { matchingItem } from "../../src/catalogue/shopping-match.ts";

const item = (name: string, checked = false): ShoppingItem => ({
  alternative: null,
  batchId: null,
  checked,
  id: name,
  name,
  plannedFor: null,
  quantity: null,
  usedFor: null,
  weekId: null,
});

const found = (product: string, items: readonly ShoppingItem[]) =>
  matchingItem(product, items).pipe(
    Option.map(({ name }) => name),
    Option.getOrNull
  );

describe("the line of the list a product answers", () => {
  const list = Arr.map(
    ["Cabillaud", "Riz basmati", "Haricots verts surgelés"],
    (name) => item(name)
  );

  it("shares a word with the packaging", () => {
    expect(found("Filet de cabillaud MSC 2x130g", list)).toBe("Cabillaud");
    expect(found("Riz basmati Synthetic 1kg", list)).toBe("Riz basmati");
  });

  it("ignores accents and case", () => {
    expect(found("HARICOTS VERTS EXTRA-FINS SURGELÉS", list)).toBe(
      "Haricots verts surgelés"
    );
  });

  it("is none when the product is not on the list", () => {
    expect(found("Muesli chocolat noisette", list)).toBeNull();
  });

  it("is the shortest when several fit", () => {
    expect(
      found("Riz basmati", [item("Riz basmati complet"), item("Riz")])
    ).toBe("Riz");
  });

  it("is not one already ticked", () => {
    expect(found("Filet de cabillaud", [item("Cabillaud", true)])).toBeNull();
  });

  it("is not one that shares a word that means nothing", () => {
    expect(
      found("Yaourt nature bio", [item("Filet de poulet nature")])
    ).toBeNull();
  });
});

describe("the same, in English", () => {
  const list = Arr.map(["Cod", "Basmati rice", "Frozen green beans"], (name) =>
    item(name)
  );

  it("shares a word with the packaging", () => {
    expect(found("Cod fillets MSC 2x130g", list)).toBe("Cod");
    expect(found("Organic basmati rice 1kg", list)).toBe("Basmati rice");
  });

  it("is not one that shares a word that means nothing", () => {
    expect(
      found("The fresh organic plain yogurt", [item("Fresh chicken fillets")])
    ).toBeNull();
    expect(found("Sliced bread with seeds", [item("Sliced ham")])).toBeNull();
  });

  it("keeps tea apart from the English article", () => {
    expect(found("Thé vert bio", [item("Thé")])).toBe("Thé");
    expect(found("The green tea", [item("Thé")])).toBeNull();
  });
});
