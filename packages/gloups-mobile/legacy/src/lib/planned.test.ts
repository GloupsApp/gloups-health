import type { PlannedIngredient } from "@gloups/contracts";

import { plateWeight } from "./planned";

const line = (name: string, quantity: string | null): PlannedIngredient => ({
  alternative: null,
  name,
  quantity,
});

describe("plateWeight", () => {
  it("adds up grams and kilos", () => {
    expect(
      plateWeight([
        line("Riz", "180 g"),
        line("Poulet", "0,5 kg"),
        line("Courgette", "150g"),
      ])
    ).toEqual({ exact: true, grams: 830 });
  });

  it("reads the words people write", () => {
    expect(
      plateWeight([line("Farine", "250 grammes"), line("Beurre", "30 gr")])
    ).toEqual({
      exact: true,
      grams: 280,
    });
  });

  it("is short of what it cannot weigh", () => {
    expect(
      plateWeight([line("Riz", "180 g"), line("Oeufs", "2"), line("Sel", null)])
    ).toEqual({
      exact: false,
      grams: 180,
    });
  });

  it("leaves alone what only starts like a weight", () => {
    expect(
      plateWeight([line("Ail", "2 gousses"), line("Lait", "20 cl")])
    ).toEqual({
      exact: false,
      grams: 0,
    });
  });

  it("reads the English words for a weight", () => {
    expect(
      plateWeight([
        line("Flour", "250 grams"),
        line("Chicken", "1 kilogram"),
        line("Butter", "1 gram"),
      ])
    ).toEqual({ exact: true, grams: 1251 });
    expect(plateWeight([line("Beef", "1 lb"), line("Cheese", "2 oz")])).toEqual(
      { exact: true, grams: 510.3 }
    );
  });
});
