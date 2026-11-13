import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { showToast, ToastHost } from "./Toast";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light" },
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

describe("ToastHost", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("says the message aloud, offers the way back and goes away on its own", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const undo = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastHost />
      </SafeAreaProvider>
    );

    await act(() =>
      showToast("Ajouté au déjeuner, 420 kcal", {
        label: "Annuler",
        onPress: undo,
      })
    );
    expect(screen.getByText("Ajouté au déjeuner, 420 kcal")).toBeTruthy();
    expect(announce).toHaveBeenCalledWith(
      "Ajouté au déjeuner, 420 kcal. Annuler possible."
    );

    await fireEvent.press(screen.getByRole("button", { name: "Annuler" }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Ajouté au déjeuner, 420 kcal")).toBeNull();

    await act(() => showToast("Repas supprimé"));
    await act(() => jest.advanceTimersByTime(4000));
    expect(screen.queryByText("Repas supprimé")).toBeNull();
  });
});
