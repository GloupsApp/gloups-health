import { fireEvent, render, screen } from "@testing-library/react-native";

import { GoogleButton } from "./google-button";

describe("GoogleButton", () => {
  it("says what Google asks it to say, and signs in on a tap", async () => {
    const onPress = jest.fn();
    await render(<GoogleButton onPress={onPress} />);

    expect(screen.getByText("Continuer avec Google")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Continuer avec Google" })
    );

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("shows it is busy and takes no second tap while signing in", async () => {
    const onPress = jest.fn();
    await render(<GoogleButton onPress={onPress} loading />);

    const button = screen.getByRole("button", {
      name: "Continuer avec Google",
    });

    expect(button.props.accessibilityState).toMatchObject({
      busy: true,
      disabled: true,
    });
    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
  });
});
