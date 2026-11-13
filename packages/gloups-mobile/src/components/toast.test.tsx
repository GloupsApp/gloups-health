import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { showToast, ToastHost } from "./toast";

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(),
}));

const metrics = {
  frame: { height: 844, width: 390, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 47 },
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
