import type { EstimationItem } from "@gloups/contracts";
import { render, screen } from "@testing-library/react-native";

import { AnalysingSheet } from "./AnalysingSheet";

const item = (name: string, kcal: number): EstimationItem => ({
  name,
  quantity: 100,
  unit: "g",
  grams: 0,
  ciqualCode: null,
  hidden: false,
  kcal,
  proteinG: 1,
  carbG: 1,
  fatG: 1,
  fiberG: 1,
  alcoholG: 0,
  alternatives: [],
  confidence: 0.7,
});

describe("AnalysingSheet", () => {
  it("shows what was typed while nothing is recognised yet", async () => {
    await render(<AnalysingSheet what="poulet curry" items={[]} />);
    expect(screen.getByText("«\u00a0poulet curry\u00a0»")).toBeTruthy();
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
