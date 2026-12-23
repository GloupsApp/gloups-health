import type { Meal, MealTip } from "@gloups/contracts";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { MealResult } from "./meal-result";

const meal: Meal = {
  alcoholG: 0,
  carbG: 56,
  eatenAt: new Date(2026, 8, 10, 19, 20),
  eatenShare: 1,
  fatG: 17,
  fiberG: 4,
  hasPhoto: false,
  id: "m1",
  items: [
    {
      alcoholG: 0,
      alternatives: [
        {
          alcoholG: 0,
          carbG: 45,
          fatG: 1.7,
          fiberG: 3.2,
          kcal: 215,
          name: "Riz complet",
          proteinG: 5,
        },
      ],
      carbG: 52,
      confidence: 0.7,
      fatG: 0.5,
      fiberG: 0.6,
      grams: 180,
      hidden: false,
      id: "i1",
      kcal: 240,
      name: "Riz basmati",
      photoId: null,
      proteinG: 5,
      quantity: 180,
      unit: "g",
    },
    {
      alcoholG: 0,
      alternatives: [],
      carbG: 0,
      confidence: 0.8,
      fatG: 4.5,
      fiberG: 0,
      grams: 120,
      hidden: false,
      id: "i2",
      kcal: 198,
      name: "Poulet grillé",
      photoId: null,
      proteinG: 36,
      quantity: 120,
      unit: "g",
    },
  ],
  kcalHigh: 628,
  kcalLow: 504,
  mealType: "dinner",
  model: "claude-opus-5",
  photos: [],
  proteinG: 42,
  scale: null,
  scaleFactor: 1,
  source: "text",
  status: "analyzed",
  title: "Poulet curry, riz basmati",
  totalKcal: 566,
};

describe("MealResult", () => {
  it("shows one figure, and says it is an estimate", async () => {
    await render(<MealResult meal={meal} />);
    expect(screen.getByText("566")).toBeTruthy();
    expect(screen.getByText("cal environ")).toBeTruthy();
  });

  it("gives the macros on one line, fibre left to the opened rows", async () => {
    await render(<MealResult meal={meal} />);
    expect(screen.getByText("42\u00A0g prot.")).toBeTruthy();
    expect(screen.getByText("56\u00A0g gluc.")).toBeTruthy();
    expect(screen.getByText("17\u00A0g lip.")).toBeTruthy();
    expect(screen.queryByText(/fibres/iu)).toBeNull();
  });

  it("claims no estimate on declared values", async () => {
    await render(
      <MealResult meal={{ ...meal, kcalHigh: 566, kcalLow: 566 }} />
    );
    expect(screen.getByText("cal")).toBeTruthy();
  });

  it("lists every item with its quantity", async () => {
    await render(<MealResult meal={meal} />);
    expect(screen.getByText("Riz basmati")).toBeTruthy();
    expect(screen.getByText("180 g")).toBeTruthy();
    expect(screen.getByText("Poulet grillé")).toBeTruthy();
  });

  it("says which moment of the day it was filed under, and at what hour", async () => {
    await render(<MealResult meal={meal} />);
    expect(screen.getByText("Dîner · 19\u00A0h\u00A020")).toBeTruthy();
  });

  it("files the meal under another moment, from the sheet behind the chip", async () => {
    const onMealType = jest.fn();
    await render(<MealResult meal={meal} onMealType={onMealType} />);

    expect(screen.queryByLabelText("Ranger en Petit-déj")).toBeNull();

    await fireEvent.press(
      screen.getByLabelText("Dîner · 19\u00A0h\u00A020, changer le moment")
    );
    await fireEvent.press(screen.getByLabelText("Ranger en Petit-déj"));
    expect(onMealType).toHaveBeenCalledWith("breakfast");
  });

  it("offers the other food the model hesitated over, and reports the choice", async () => {
    const onSwap = jest.fn();
    await render(<MealResult meal={meal} onSwap={onSwap} />);

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );
    await fireEvent.press(
      screen.getByLabelText("Remplacer Riz basmati par Riz complet")
    );
    expect(onSwap).toHaveBeenCalledWith("i1", "Riz complet");
  });

  it("keeps the alternatives of a food the model was sure of inside its opened line", async () => {
    await render(<MealResult meal={meal} onSwap={jest.fn()} />);
    expect(screen.queryByText("Ou plutôt")).toBeNull();

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );
    expect(screen.getAllByText("Ou plutôt")).toHaveLength(1);
  });

  it("fixes one portion without touching the rest of the meal", async () => {
    const onResize = jest.fn();
    await render(<MealResult meal={meal} onResize={onResize} />);

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );
    await fireEvent.press(screen.getByLabelText("Plus"));

    expect(onResize).toHaveBeenCalledWith("i1", 190, undefined);
  });

  it("takes a quantity typed in, comma and all", async () => {
    const onResize = jest.fn();
    await render(<MealResult meal={meal} onResize={onResize} />);

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );
    await fireEvent.changeText(screen.getByLabelText("Quantité"), "62,5");
    await fireEvent(screen.getByLabelText("Quantité"), "blur");

    expect(onResize).toHaveBeenCalledWith("i1", 62.5, undefined);
  });

  it("says the same portion in another unit, with the number that fits it", async () => {
    const onResize = jest.fn();
    await render(<MealResult meal={meal} onResize={onResize} />);

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );
    await fireEvent.press(screen.getByLabelText("Changer d'unité"));
    await fireEvent.press(screen.getByText("bol"));

    // A hundred and eighty grams of rice is one bowl, not a hundred and eighty.
    expect(onResize).toHaveBeenCalledWith("i1", 1, "bol");
  });

  it("puts the weight there when a counted portion becomes grams", async () => {
    const onResize = jest.fn();

    const counted = {
      ...meal,
      items: [
        {
          ...meal.items[0],
          grams: 120,
          name: "Œuf",
          quantity: 2,
          unit: "pièce",
        },
      ],
    };

    await render(<MealResult meal={counted} onResize={onResize} />);

    await fireEvent.press(screen.getByLabelText("Voir le détail de Œuf"));
    await fireEvent.press(screen.getByLabelText("Changer d'unité"));
    await fireEvent.press(screen.getByText("g"));

    expect(onResize).toHaveBeenCalledWith("i1", 120, "g");
  });

  it("drops a food the estimation invented", async () => {
    const onRemove = jest.fn();
    await render(<MealResult meal={meal} onRemove={onRemove} />);

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );
    await fireEvent.press(
      screen.getByLabelText("Retirer Riz basmati du repas")
    );

    expect(onRemove).toHaveBeenCalledWith("i1");
  });

  it("moves the meal to the hour it was eaten", async () => {
    const onTime = jest.fn();

    const now = jest
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 8, 10, 20, 20).getTime());

    await render(<MealResult meal={meal} onTime={onTime} />);

    await fireEvent.press(
      screen.getByLabelText("Dîner · 19\u00A0h\u00A020, changer le moment")
    );
    await fireEvent.press(screen.getByLabelText("Noter ce repas il y a 1 h"));

    expect(onTime).toHaveBeenCalledWith(new Date(2026, 8, 10, 19, 20));
    now.mockRestore();
  });

  it("moves a forgotten meal to yesterday, at its own hour", async () => {
    const onTime = jest.fn();

    const now = jest
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 8, 10, 20, 20).getTime());

    await render(<MealResult meal={meal} onTime={onTime} />);

    await fireEvent.press(
      screen.getByLabelText("Dîner · 19\u00A0h\u00A020, changer le moment")
    );
    await fireEvent.press(screen.getByLabelText("Noter ce repas hier"));

    expect(onTime).toHaveBeenCalledWith(new Date(2026, 8, 9, 19, 20));
    now.mockRestore();
  });

  it("says so when the meal is not from today", async () => {
    const now = jest
      .spyOn(Date, "now")
      .mockReturnValue(new Date(2026, 8, 11, 9, 0).getTime());

    await render(<MealResult meal={meal} onTime={jest.fn()} />);

    expect(
      screen.getByLabelText("Dîner · hier 19\u00A0h\u00A020, changer le moment")
    ).toBeTruthy();
    now.mockRestore();
  });

  const unsure = {
    ...meal,
    items: [
      ...meal.items,
      {
        alcoholG: 0,
        alternatives: [
          {
            alcoholG: 0,
            carbG: 0,
            fatG: 0,
            fiberG: 0,
            kcal: 0,
            name: "Thé non sucré",
            proteinG: 0,
          },
        ],
        carbG: 30,
        confidence: 0.35,
        fatG: 0,
        fiberG: 0,
        grams: 255,
        hidden: false,
        id: "i3",
        kcal: 125,
        name: "Jus de pomme",
        photoId: null,
        proteinG: 0,
        quantity: 250,
        unit: "ml",
      },
    ],
  };

  it("flags a line the model could not identify, and lets it go", async () => {
    const onRemove = jest.fn();
    await render(
      <MealResult meal={unsure} onSwap={jest.fn()} onRemove={onRemove} />
    );

    // The badge on the line itself; the headline says how much it weighs.
    expect(screen.getAllByText("À vérifier")).toHaveLength(1);
    expect(
      screen.getByLabelText("Remplacer Jus de pomme par Thé non sucré")
    ).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText("Jus de pomme, ce n'était rien")
    );
    expect(onRemove).toHaveBeenCalledWith("i3");
  });

  it("counts an unnamed line at its estimate, and puts it at the top of the plate", async () => {
    await render(
      <MealResult
        meal={{ ...unsure, totalKcal: 691 }}
        onSwap={jest.fn()}
        onConfirm={jest.fn()}
      />
    );

    expect(screen.getByText("691")).toBeTruthy();
    expect(screen.getByText("125 cal")).toBeTruthy();
    expect(
      screen.getAllByLabelText(/^Voir le détail de/u)[0].props
        .accessibilityLabel
    ).toBe("Voir le détail de Jus de pomme");
  });

  const cooked = {
    ...meal,
    items: [
      ...meal.items,
      {
        alcoholG: 0,
        alternatives: [],
        carbG: 0,
        confidence: 0.9,
        fatG: 10,
        fiberG: 0,
        grams: 10,
        hidden: true,
        id: "i4",
        kcal: 90,
        name: "Huile d'olive",
        photoId: null,
        proteinG: 0,
        quantity: 10,
        unit: "g",
      },
    ],
  };

  it("asks about the cooking fat on a line of the plate", async () => {
    const onCooking = jest.fn();
    await render(<MealResult meal={cooked} onCooking={onCooking} />);

    expect(screen.getByText("Matière grasse")).toBeTruthy();
    expect(screen.getByText("10\u00A0g d'huile ou de beurre")).toBeTruthy();
    expect(screen.queryByText("Huile d'olive")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Sans matière grasse"));
    expect(onCooking).toHaveBeenCalledWith(false);
  });

  it("offers one tip, as the last line of the plate", async () => {
    const onTip = jest.fn();

    const tip: MealTip = {
      action: { itemId: "i1", kind: "resize", quantity: 90 },
      deltaKcal: -120,
      deltaProteinG: 0,
      text: "Moitié moins de riz",
    };

    await render(<MealResult meal={meal} tip={tip} onTip={onTip} />);

    expect(screen.getByText("-120\u00A0cal")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Moitié moins de riz"));
    expect(onTip).toHaveBeenCalledWith(tip);
  });

  it("corrects the whole meal in a sentence from the foot of the plate", async () => {
    const onCorrect = jest.fn();
    await render(<MealResult meal={meal} onCorrect={onCorrect} />);

    await fireEvent.press(screen.getByText("Corriger en une phrase"));
    expect(onCorrect).toHaveBeenCalled();
  });

  it("counts the line once it is vouched for", async () => {
    const onConfirm = jest.fn();
    await render(
      <MealResult meal={unsure} onSwap={jest.fn()} onConfirm={onConfirm} />
    );

    await fireEvent.press(
      screen.getByLabelText("Oui, c'était bien Jus de pomme")
    );
    expect(onConfirm).toHaveBeenCalledWith("i3");
  });

  it("keeps a line's own macros folded away until it is touched", async () => {
    await render(<MealResult meal={meal} />);
    expect(screen.queryByText("Protéines")).toBeNull();

    await fireEvent.press(
      screen.getByLabelText("Voir le détail de Riz basmati")
    );

    expect(screen.getByText("52 g")).toBeTruthy();
    // Only the food that was touched opens.
    expect(screen.getAllByText("Glucides")).toHaveLength(1);
  });
});
