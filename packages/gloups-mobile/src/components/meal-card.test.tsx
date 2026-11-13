import type { Meal } from "@gloups/contracts";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { MealCard } from "./meal-card";

const meal: Meal = {
  alcoholG: 0,
  carbG: 52,
  eatenAt: new Date(2026, 8, 10, 12, 45),
  eatenShare: 1,
  fatG: 24,
  fiberG: 6,
  hasPhoto: false,
  id: "m1",
  items: [],
  kcalHigh: 700,
  kcalLow: 590,
  mealType: "lunch",
  model: "claude-opus-5",
  photos: [],
  proteinG: 38,
  scale: null,
  scaleFactor: 1,
  source: "photo",
  status: "analyzed",
  title: "Poke bowl saumon",
  totalKcal: 640,
};

describe("MealCard", () => {
  it("opens the meal when touched", async () => {
    const onOpen = jest.fn();
    await render(<MealCard meal={meal} onOpen={onOpen} />);

    await fireEvent.press(
      screen.getByLabelText(
        "Poke bowl saumon, 640 calories, déjeuner à 12\u00A0h\u00A045"
      )
    );
    expect(onOpen).toHaveBeenCalledWith("m1");
  });

  it("does not open a meal that is still waiting to be sent", async () => {
    const onOpen = jest.fn();
    await render(
      <MealCard meal={{ ...meal, status: "pending" }} onOpen={onOpen} />
    );

    await fireEvent.press(
      screen.getByLabelText("Poke bowl saumon, en attente de réseau")
    );
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("under a heading that already names the moment", () => {
  it("says the hour alone", async () => {
    await render(<MealCard meal={meal} moment={false} />);

    expect(screen.queryByText(/Déjeuner/u)).toBeNull();
    expect(screen.getByText("12\u00A0h\u00A045")).toBeTruthy();
  });
});
