import type { DaySummary } from "@gloups/contracts";
import { render, screen } from "@testing-library/react-native";

import { CalorieRing } from "./CalorieRing";

const summary: DaySummary = {
  budgetKcal: 2420,
  baseBudgetKcal: 2100,
  activeKcal: 320,
  activeDoneKcal: 320,
  restingKcal: 2100,
  movingKcal: 320,
  usualMovingKcal: 240,
  usualSource: "watch" as const,
  untilRaiseKcal: 0,
  recentActivity: [],
  deltaKcal: -550,
  planned: [],
  plannedKcal: 0,
  adjustKcal: 0,
  adjustment: null,
  hunger: null,
  asksHunger: false,
  fasted: [],
  steps: 8000,
  objectiveSource: "measured" as const,
  consumedKcal: 1150,
  remainingKcal: 1270,
  protein: { consumedG: 68, targetG: 130 },
  carb: { consumedG: 126, targetG: 230 },
  fat: { consumedG: 42, targetG: 70 },
  fiber: { consumedG: 11, targetG: 30 },
  alcoholG: 0,
  pendingCount: 0,
  meals: [],
};

describe("CalorieRing", () => {
  it("shows the remaining calories and the three figures behind them", async () => {
    await render(<CalorieRing now={new Date()} summary={summary} />);

    expect(screen.getByText("1 270")).toBeTruthy();
    expect(screen.getByText("cal restantes")).toBeTruthy();
    // The two figures the day is judged on, and nothing else.
    expect(screen.getByText("2 420")).toBeTruthy();
    expect(screen.getByText("1 150")).toBeTruthy();
  });

  it("shows only what the watch added past the usual day", async () => {
    await render(<CalorieRing now={new Date()} summary={summary} />);

    expect(
      screen.getByLabelText(
        "320 calories bougées, 80 calories de plus à manger"
      )
    ).toBeTruthy();
    expect(screen.getByText("+80 cal")).toBeTruthy();
  });

  it("keeps the arithmetic to its own page", async () => {
    await render(<CalorieRing now={new Date()} summary={summary} />);

    expect(screen.queryByText(/prévues/)).toBeNull();
    expect(screen.queryByText(/de base/)).toBeNull();
    expect(screen.getByLabelText("Plus actif que d'habitude")).toBeTruthy();
  });

  it("opens the arithmetic from a plain door on a day no watch followed", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          objectiveSource: "estimated",
          activeKcal: 0,
          activeDoneKcal: 0,
        }}
      />
    );

    expect(screen.getByLabelText("D'où vient ce chiffre ?")).toBeTruthy();
  });

  it("carries the macros in the same card", async () => {
    await render(<CalorieRing now={new Date()} summary={summary} />);

    expect(screen.getByLabelText("Protéines, 68 grammes sur 130")).toBeTruthy();
    expect(screen.getByText("126")).toBeTruthy();
    expect(screen.getByText("126/230 g")).toBeTruthy();
    expect(screen.getByText("11/30 g")).toBeTruthy();
  });

  it("says a macro went past its target without leaning on colour", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{ ...summary, protein: { consumedG: 152, targetG: 130 } }}
      />
    );

    expect(
      screen.getByLabelText("Protéines, 152 grammes sur 130, au-dessus")
    ).toBeTruthy();
    expect(screen.getByText("152")).toBeTruthy();
  });

  it("draws no green arc on a day no watch followed", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          objectiveSource: "estimated",
          usualSource: "profile",
          activeKcal: 0,
          activeDoneKcal: 0,
          movingKcal: 552,
          steps: 0,
          budgetKcal: 2100,
          remainingKcal: 950,
        }}
      />
    );
    expect(screen.queryByLabelText(/calories bougées/)).toBeNull();
    expect(screen.queryByText("Bougé")).toBeNull();
  });

  it("reads as a budget rather than a remainder on an untouched day", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          activeKcal: 0,
          activeDoneKcal: 0,
          steps: 0,
          budgetKcal: 2100,
          consumedKcal: 0,
          remainingKcal: 2100,
        }}
      />
    );
    expect(screen.getByText("cal à manger")).toBeTruthy();
  });

  it("counts the steps under what was moved", async () => {
    await render(<CalorieRing now={new Date()} summary={summary} />);

    expect(screen.getByText("8 000 pas")).toBeTruthy();
  });

  it("shows alcohol under the macros, outside them", async () => {
    await render(
      <CalorieRing now={new Date()} summary={{ ...summary, alcoholG: 18.2 }} />
    );

    expect(screen.getByText("hors macros")).toBeTruthy();
    expect(screen.getByText("127 cal")).toBeTruthy();
  });

  it("says when the movement shown is an old reading", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={summary}
        readAt={new Date(Date.now() - 2 * 60 * 60 * 1000)}
      />
    );

    expect(screen.getByText("lu il y a 2 h")).toBeTruthy();
    expect(screen.queryByText("8 000 pas")).toBeNull();
  });

  it("shows how far the watch still is from the usual day", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          objectiveSource: "estimated",
          activeKcal: 0,
          activeDoneKcal: 290,
          movingKcal: 410,
          usualMovingKcal: 410,
          untilRaiseKcal: 120,
          steps: 7716,
        }}
      />
    );

    expect(
      screen.getByLabelText("290 calories bougées sur 410 habituelles")
    ).toBeTruthy();
    expect(screen.getByText("/ 410 cal")).toBeTruthy();
    expect(screen.queryByText("+0 cal")).toBeNull();
    expect(screen.getByText("7 716 pas")).toBeTruthy();
  });

  // Ta dépense here is 2 100 at rest, 240 usual and 80 more from the watch: 2 420.
  it("says a day past the objective but under ta dépense is still a losing day", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          budgetKcal: 1870,
          consumedKcal: 1990,
          remainingKcal: -120,
        }}
      />
    );

    // In the ring and beside it, under Mangé.
    expect(screen.getAllByText("1 990")).toHaveLength(2);
    expect(screen.getByText("cal mangées")).toBeTruthy();
    expect(screen.queryByText("cal restantes")).toBeNull();
    expect(screen.getByText("Toujours une journée de perte")).toBeTruthy();
    expect(
      screen.getByText("Encore 430\u00a0cal avant l'équilibre")
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^1 990 calories mangées, 120 calories au-dessus de l'objectif du jour, encore 430 calories avant l'équilibre/
      )
    ).toBeTruthy();
  });

  it("says how far past ta dépense a day went, without weighing on the week", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          budgetKcal: 1870,
          consumedKcal: 2534,
          remainingKcal: -664,
        }}
      />
    );

    // In the ring and beside it, under Mangé.
    expect(screen.getAllByText("2 534")).toHaveLength(2);
    expect(
      screen.getByText("114\u00a0cal au-dessus de l'équilibre")
    ).toBeTruthy();
    expect(
      screen.getByText("Un jour seul ne fait pas la semaine")
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^2 534 calories mangées, 664 calories au-dessus de l'objectif du jour, 114 calories au-dessus de l'équilibre/
      )
    ).toBeTruthy();
    expect(screen.queryByText("D'où vient ce chiffre\u202f?")).toBeNull();
  });

  it("tells VoiceOver how much more movement raises the objective", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          objectiveSource: "estimated",
          activeDoneKcal: 290,
          usualMovingKcal: 410,
          untilRaiseKcal: 120,
        }}
      />
    );

    expect(
      screen.getByLabelText(
        /290 calories bougées sur 410 habituelles\. Encore 120 calories et ton objectif du jour monte$/
      )
    ).toBeTruthy();
  });
});
