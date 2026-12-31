import { describe, expect, it } from "@effect/vitest";

import { dishVisual } from "../../src/kit/dish-visual.ts";

describe("dishVisual", () => {
  it("draws the dish the title starts with", () => {
    expect(dishVisual("Gratin de coquillettes au jambon")).toBe("gratin");
    expect(
      dishVisual("Burger de poulet croustillant, sauce yaourt-citron")
    ).toBe("burger");
    expect(dishVisual("Poulet basquaise, riz")).toBe("chicken");
    expect(dishVisual("Saumon au four, écrasé de pommes de terre")).toBe(
      "fish"
    );
    expect(dishVisual("Hachis parmentier au potiron")).toBe("mash");
  });

  it("prefers the longer name on a tie", () => {
    expect(dishVisual("Chocolat chaud non sucré")).toBe("drink");
    expect(dishVisual("Tarte aux pommes")).toBe("cake");
    expect(dishVisual("Tarte poireaux lardons")).toBe("quiche");
  });

  it("reads accents and ligatures as plain letters", () => {
    expect(dishVisual("Œufs brouillés, tartine")).toBe("eggs");
    expect(dishVisual("Velouté de courge")).toBe("soup");
  });

  it("falls back on the moment", () => {
    expect(dishVisual("Monster Ultra White")).toBe("drink");
    expect(dishVisual("Truc mystère", "breakfast")).toBe("toast");
    expect(dishVisual("Truc mystère", "snack")).toBe("fruit");
    expect(dishVisual("Truc mystère")).toBe("plate");
  });
});
