import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { Text } from "react-native";

import { Tap } from "./tap";

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: jest.fn(() => Promise.resolve()),
}));

describe("Tap", () => {
  beforeEach(() => jest.clearAllMocks());

  it("presses through to its handler, without a buzz by default", async () => {
    const onPress = jest.fn();
    await render(
      <Tap onPress={onPress} accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>
    );
    await fireEvent.press(screen.getByLabelText("Ajouter"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
  });

  it("buzzes when the action goes, if asked to", async () => {
    await render(
      <Tap onPress={jest.fn()} haptic accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>
    );
    await fireEvent.press(screen.getByLabelText("Ajouter"));
    expect(Haptics.impactAsync).toHaveBeenCalledWith("light");
  });

  it("does nothing while disabled", async () => {
    const onPress = jest.fn();
    await render(
      <Tap onPress={onPress} disabled accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>
    );
    await fireEvent.press(screen.getByLabelText("Ajouter"));
    expect(onPress).not.toHaveBeenCalled();
  });
});
