import { fireEvent, render, screen } from "@testing-library/react-native";

import { Button } from "./Button";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light" },
}));

describe("Button", () => {
  it("presses through and reads as a button", async () => {
    const onPress = jest.fn();
    await render(<Button label="Enregistrer" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("button", { name: "Enregistrer" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("refuses a second tap while loading, and says it is busy", async () => {
    const onPress = jest.fn();
    await render(<Button label="Enregistrer" onPress={onPress} loading />);
    const button = screen.getByRole("button", { name: "Enregistrer" });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toEqual(
      expect.objectContaining({ busy: true, disabled: true })
    );
  });
});
