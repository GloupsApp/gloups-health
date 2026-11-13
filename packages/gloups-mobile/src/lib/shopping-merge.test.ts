import type { ShoppingItem } from "@gloups/contracts";

import { mergeLines } from "./shopping-merge";

const item = (
  name: string,
  quantity: string | null,
  extra: Partial<ShoppingItem> = {}
): ShoppingItem => ({
  alternative: null,
  batchId: null,
  checked: false,
  id: `${name}-${quantity}`,
  name,
  plannedDate: null,
  plannedMealId: null,
  quantity,
  usedFor: null,
  ...extra,
});

describe("mergeLines", () => {
  it("adds up the same thing bought for several dishes", () => {
    const [line] = mergeLines(
      [
        item("Oignons", "2", { usedFor: "Chili" }),
        item("oignon", "1", { usedFor: "Curry" }),
      ],
      "2026-09-23"
    );

    expect(line.quantity).toBe("3");
    expect(line.usedFor).toBe("Chili, Curry");
    expect(line.ids).toHaveLength(2);
  });

  it("converts weights, and keeps what does not share a unit side by side", () => {
    expect(
      mergeLines([item("Riz", "300 g"), item("Riz", "0,8 kg")], "")[0].quantity
    ).toBe("1,1 kg");
    expect(
      mergeLines([item("Tomates", "2"), item("Tomates", "400 g")], "")[0]
        .quantity
    ).toBe("2 + 400 g");
    expect(
      mergeLines(
        [
          item("Filets de poulet", "2 filets"),
          item("Filets de poulet", "1 filet"),
        ],
        ""
      )[0].quantity
    ).toBe("3 filets");
  });

  it("is ticked only when every item behind it is", () => {
    const lines = mergeLines(
      [item("Lait", "1 l", { checked: true }), item("Lait", "50 cl")],
      ""
    );

    expect(lines[0].checked).toBe(false);
    expect(lines[0].quantity).toBe("50 cl");
  });
});

describe("mergeLines, in English", () => {
  it("adds up an English plural and its singular", () => {
    const [line] = mergeLines([item("Tomatoes", "2"), item("tomato", "1")], "");
    expect(line.quantity).toBe("3");
    expect(line.ids).toHaveLength(2);
    expect(
      mergeLines([item("Peaches", null), item("Peach", null)], "")
    ).toHaveLength(1);
    expect(
      mergeLines([item("Strawberries", null), item("Strawberry", null)], "")
    ).toHaveLength(1);
  });

  it("still meets a French plural and its singular", () => {
    expect(
      mergeLines([item("Pêches", null), item("pêche", null)], "")
    ).toHaveLength(1);
    expect(
      mergeLines([item("Mâche", null), item("Mâches", null)], "")
    ).toHaveLength(1);
  });

  it("reads the units written out", () => {
    expect(
      mergeLines([item("Rice", "300 grams"), item("Rice", "200 g")], "")[0]
        .quantity
    ).toBe("500 g");
    expect(
      mergeLines([item("Rice", "500 grams"), item("Rice", "1 kilo")], "")[0]
        .quantity
    ).toMatch(/^1[.,]5 kg$/u);
    expect(
      mergeLines([item("Milk", "1 liter"), item("Milk", "1 litre")], "")[0]
        .quantity
    ).toBe("2 l");
    expect(
      mergeLines(
        [item("Salmon", "2 fillets"), item("Salmon", "1 fillet")],
        ""
      )[0].quantity
    ).toBe("3 fillets");
    expect(
      mergeLines(
        [item("Onions", "2 large onions"), item("Onions", "1 large onion")],
        ""
      )[0].quantity
    ).toBe("3 large onions");
  });
});
