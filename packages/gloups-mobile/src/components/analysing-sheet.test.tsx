import type { EstimationItem } from "@gloups/contracts";
import { render, screen } from "@testing-library/react-native";

import { AnalysingSheet } from "./analysing-sheet";

const item = (name: string, kcal: number): EstimationItem => ({
  alcoholG: 0,
  alternatives: [],
  carbG: 1,
  ciqualCode: null,
  confidence: 0.7,
  fatG: 1,
  fiberG: 1,
  grams: 0,
  hidden: false,
  kcal,
  name,
  proteinG: 1,
  quantity: 100,
  unit: "g",
});

describe("AnalysingSheet", () => {
  it("shows what was typed while nothing is recognised yet", async () => {
    await render(<AnalysingSheet what="poulet curry" items={[]} />);
    expect(screen.getByText("«\u00A0poulet curry\u00A0»")).toBeTruthy();
    expect(screen.getByText("Je regarde")).toBeTruthy();
  });

  it("lists the foods as they arrive and adds them up", async () => {
    await render(
      <AnalysingSheet
        items={[item("Riz basmati", 240), item("Poulet grillé", 198)]}
      />
    );

    expect(screen.getByText("Riz basmati")).toBeTruthy();
    expect(screen.getByText("Poulet grillé")).toBeTruthy();
    expect(screen.getByText("438")).toBeTruthy();
    expect(screen.getByText("Total en cours")).toBeTruthy();
  });

  it("waits on the photo itself, and pins each food to it", async () => {
    const { rerender } = await render(
      <AnalysingSheet photo="AAAA" items={[]} />
    );

    expect(screen.getByText("Je regarde ton assiette")).toBeTruthy();

    await rerender(
      <AnalysingSheet photo="AAAA" items={[item("Riz basmati", 240)]} />
    );
    expect(screen.getByText("Riz basmati · 240 cal")).toBeTruthy();
    expect(screen.getByText("240")).toBeTruthy();
    // The typed list has no business here.
    expect(screen.queryByText("Total en cours")).toBeNull();
  });
});
