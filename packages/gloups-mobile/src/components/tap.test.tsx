import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { Text } from "react-native";

import { Tap } from "./tap";

describe("Tap", () => {
  const impact = jest.spyOn(Haptics, "impactAsync");

  beforeEach(() => {
    impact.mockReset();
    impact.mockResolvedValue();
  });

  it("presses through to its handler, without a buzz by default", async () => {
    const onPress = jest.fn();
    await render(
      <Tap onPress={onPress} accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>
    );
    await fireEvent.press(screen.getByLabelText("Ajouter"));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(impact).not.toHaveBeenCalled();
  });

  it("buzzes when the action goes, if asked to", async () => {
    await render(
      <Tap onPress={jest.fn()} haptic accessibilityLabel="Ajouter">
        <Text>+</Text>
      </Tap>
    );
    await fireEvent.press(screen.getByLabelText("Ajouter"));
    expect(impact).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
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
