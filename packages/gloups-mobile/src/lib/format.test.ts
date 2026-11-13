import { formatKcal, formatMealType, formatTime } from "./format";

describe("formatKcal", () => {
  it("groups thousands with a narrow no-break space", () => {
    expect(formatKcal(1270)).toBe("1 270");
  });

  it("leaves values under a thousand untouched", () => {
    expect(formatKcal(950)).toBe("950");
  });

  it("keeps the minus sign on a negative remainder", () => {
    expect(formatKcal(-200)).toBe("−200");
  });
});

describe("formatMealType", () => {
  it("translates the meal type to French", () => {
    expect(formatMealType("breakfast")).toBe("Petit-déjeuner");
    expect(formatMealType("snack")).toBe("Collation");
  });
});

describe("formatTime", () => {
  it("uses the French hour format", () => {
    expect(formatTime(new Date(2026, 8, 9, 8, 10))).toBe("8\u00a0h\u00a010");
  });
});
