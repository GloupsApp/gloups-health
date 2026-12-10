import type { DaySummary } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { render, screen } from "@testing-library/react-native";

import { todayKey } from "@/store/day";

import { CalorieRing } from "./calorie-ring";
import { ringModel } from "./calorie-ring-model";

/** Where the ring keeps the day it last celebrated a raised budget. */
const CELEBRATED = "gloups.ring.celebrated";

const summary: DaySummary = {
  activeDoneKcal: 320,
  activeKcal: 320,
  adjustKcal: 0,
  adjustment: null,
  alcoholG: 0,
  asksHunger: false,
  baseBudgetKcal: 2100,
  budgetKcal: 2420,
  carb: { consumedG: 126, targetG: 230 },
  consumedKcal: 1150,
  deltaKcal: -550,
  fasted: [],
  fat: { consumedG: 42, targetG: 70 },
  fiber: { consumedG: 11, targetG: 30 },
  hunger: null,
  meals: [],
  movingKcal: 320,
  objectiveSource: "measured" as const,
  pendingCount: 0,
  planned: [],
  plannedKcal: 0,
  protein: { consumedG: 68, targetG: 130 },
  recentActivity: [],
  remainingKcal: 1270,
  restingKcal: 2100,
  steps: 8000,
  untilRaiseKcal: 0,
  usualMovingKcal: 240,
  usualSource: "watch" as const,
};

describe("CalorieRing", () => {
  // The first ring of the day raised by movement celebrates, with a second
  // "+80 cal" for two seconds. Every test but the celebration's own starts
  // after it, whatever order the tests run in.
  beforeEach(() => AsyncStorage.setItem(CELEBRATED, todayKey()));

  it("celebrates the first raised ring of the day, and only that one", async () => {
    await AsyncStorage.removeItem(CELEBRATED);

    const first = await render(
      <CalorieRing now={new Date()} summary={summary} />
    );

    // What movement earned, said a second time while the ring celebrates.
    expect(await screen.findAllByText("+80 cal")).toHaveLength(2);
    await first.unmount();

    await render(<CalorieRing now={new Date()} summary={summary} />);

    expect(screen.getAllByText("+80 cal")).toHaveLength(1);
  });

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

    expect(screen.queryByText(/prévues/u)).toBeNull();
    expect(screen.queryByText(/de base/u)).toBeNull();
    expect(screen.getByLabelText("Plus actif que d'habitude")).toBeTruthy();
  });

  it("opens the arithmetic from a plain door on a day no watch followed", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          activeDoneKcal: 0,
          activeKcal: 0,
          objectiveSource: "estimated",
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
          activeDoneKcal: 0,
          activeKcal: 0,
          budgetKcal: 2100,
          movingKcal: 552,
          objectiveSource: "estimated",
          remainingKcal: 950,
          steps: 0,
          usualSource: "profile",
        }}
      />
    );
    expect(screen.queryByLabelText(/calories bougées/u)).toBeNull();
    expect(screen.queryByText("Bougé")).toBeNull();
  });

  it("reads as a budget rather than a remainder on an untouched day", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          activeDoneKcal: 0,
          activeKcal: 0,
          budgetKcal: 2100,
          consumedKcal: 0,
          remainingKcal: 2100,
          steps: 0,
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

  it("says when the movement shown is an old reading, by the screen's clock", async () => {
    const now = new Date("2026-12-09T08:00:00.000Z");

    await render(
      <CalorieRing
        now={now}
        summary={summary}
        readAt={new Date(now.getTime() - 2 * 60 * 60 * 1000)}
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
          activeDoneKcal: 290,
          activeKcal: 0,
          movingKcal: 410,
          objectiveSource: "estimated",
          steps: 7716,
          untilRaiseKcal: 120,
          usualMovingKcal: 410,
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
      screen.getByText("Encore 430\u00A0cal avant l'équilibre")
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^1 990 calories mangées, 120 calories au-dessus de l'objectif du jour, encore 430 calories avant l'équilibre/u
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
      screen.getByText("114\u00A0cal au-dessus de l'équilibre")
    ).toBeTruthy();
    expect(
      screen.getByText("Un jour seul ne fait pas la semaine")
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^2 534 calories mangées, 664 calories au-dessus de l'objectif du jour, 114 calories au-dessus de l'équilibre/u
      )
    ).toBeTruthy();
    expect(screen.queryByText("D'où vient ce chiffre\u202F?")).toBeNull();
  });

  it("tells VoiceOver how much more movement raises the objective", async () => {
    await render(
      <CalorieRing
        now={new Date()}
        summary={{
          ...summary,
          activeDoneKcal: 290,
          objectiveSource: "estimated",
          untilRaiseKcal: 120,
          usualMovingKcal: 410,
        }}
      />
    );

    expect(
      screen.getByLabelText(
        /290 calories bougées sur 410 habituelles\. Encore 120 calories et ton objectif du jour monte$/u
      )
    ).toBeTruthy();
  });
});

describe("ringModel", () => {
  it("draws no halo on a day at the objective when ta dépense is no higher", () => {
    const ring = ringModel(
      {
        ...summary,
        budgetKcal: 2000,
        consumedKcal: 2000,
        movingKcal: 200,
        remainingKcal: 0,
        restingKcal: 1800,
        usualMovingKcal: 200,
      },
      null,
      new Date()
    );

    expect(ring.haloRatio).toBe(0);
  });
});
