import { barHeights } from "./progress";

const day = (consumedKcal: number, logged = true) => ({
  consumedKcal,
  budgetKcal: 2100,
  logged,
});

describe("barHeights", () => {
  it("puts a day exactly on target at the target line", () => {
    expect(barHeights([day(2100)], 72, 2100)).toEqual([72]);
  });

  it("draws an over-budget day above the line and a light day below", () => {
    expect(barHeights([day(2410), day(1760)], 72, 2100)).toEqual([83, 60]);
  });

  it("gives an unlogged day no bar at all", () => {
    expect(barHeights([day(0, false)], 72, 2100)).toEqual([0]);
  });

  it("does not divide by a target of zero", () => {
    expect(barHeights([day(2000)], 72, 0)).toEqual([0]);
  });
});
