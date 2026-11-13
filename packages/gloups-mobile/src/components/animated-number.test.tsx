import { render, screen } from "@testing-library/react-native";

import { formatKcal } from "@/lib/format";

import { AnimatedNumber } from "./animated-number";

describe("AnimatedNumber", () => {
  it("shows the figure formatted, as plain text", async () => {
    await render(<AnimatedNumber value={1270} format={formatKcal} />);
    // The queries fold the narrow space between thousands into a plain one.
    expect(screen.getByText("1 270")).toBeTruthy();
  });

  it("announces the value it is heading to", async () => {
    const { rerender } = await render(
      <AnimatedNumber value={1270} format={formatKcal} />
    );

    await rerender(<AnimatedNumber value={1150} format={formatKcal} />);
    expect(screen.getByLabelText("1 150")).toBeTruthy();
  });
});
