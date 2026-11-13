import type { Meal } from "@gloups/contracts";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { MealCard } from "./MealCard";

const meal: Meal = {
  id: "m1",
  eatenAt: new Date(2026, 8, 10, 12, 45),
  mealType: "lunch",
  source: "photo",
  status: "analyzed",
  hasPhoto: false,
  photos: [],
  title: "Poke bowl saumon",
  totalKcal: 640,
  kcalLow: 590,
  kcalHigh: 700,
  proteinG: 38,
  carbG: 52,
  fatG: 24,
  fiberG: 6,
  alcoholG: 0,
  model: "claude-opus-5",
  scale: null,
  scaleFactor: 1,
  eatenShare: 1,
  items: [],
};

describe("MealCard", () => {
  it("opens the meal when touched", async () => {
    const onOpen = jest.fn();
    await render(<MealCard meal={meal} onOpen={onOpen} />);

    await fireEvent.press(
      screen.getByLabelText(
        "Poke bowl saumon, 640 calories, déjeuner à 12\u00a0h\u00a045"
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

    expect(screen.queryByText(/Déjeuner/)).toBeNull();
    expect(screen.getByText("12\u00a0h\u00a045")).toBeTruthy();
  });
});
