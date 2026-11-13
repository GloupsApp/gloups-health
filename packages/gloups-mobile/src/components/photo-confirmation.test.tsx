import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { PhotoConfirmation } from "./photo-confirmation";

const mockSave = jest.fn();
const mockResize = jest.fn();

jest.mock("expo-image-manipulator", () => ({
  ImageManipulator: {
    manipulate: () => ({
      renderAsync: async () => ({
        width: 2000,
        height: 1000,
        saveAsync: mockSave,
      }),
      resize: mockResize,
    }),
  },
  SaveFormat: { JPEG: "jpeg" },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 10, left: 0, right: 0, top: 20 }),
}));

const shot = {
  depth: { distanceCm: 35, frameWidthCm: 42 },
  uri: "file:///plate.jpg",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockResolvedValue({ base64: "compressed-photo" });
});

it("prepares the photo without analysing and exposes the optional field without focusing it", async () => {
  const onAnalyse = jest.fn();
  await render(
    <PhotoConfirmation
      shot={shot}
      onAnalyse={onAnalyse}
      onRetake={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await act(async () => {});

  expect(mockSave).toHaveBeenCalledWith({
    base64: true,
    compress: 0.8,
    format: "jpeg",
  });
  expect(onAnalyse).not.toHaveBeenCalled();
  expect(
    screen.getByLabelText("Détail facultatif").props.autoFocus
  ).toBeFalsy();
  expect(screen.getByLabelText("Détail facultatif").props.maxLength).toBe(300);
  expect(screen.getByLabelText("Photo à analyser").props.resizeMode).toBe(
    "cover"
  );
});

it("shows a landscape picture whole rather than cropped", async () => {
  await render(
    <PhotoConfirmation
      shot={shot}
      onAnalyse={jest.fn()}
      onRetake={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await fireEvent(screen.getByLabelText("Photo à analyser"), "load", {
    nativeEvent: { source: { height: 3000, width: 4000 } },
  });
  expect(screen.getByLabelText("Photo à analyser").props.resizeMode).toBe(
    "contain"
  );
});

it("sends the settled note and the measurement only when confirmed", async () => {
  const onAnalyse = jest.fn();
  await render(
    <PhotoConfirmation
      shot={shot}
      onAnalyse={onAnalyse}
      onRetake={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await fireEvent.changeText(
    screen.getByLabelText("Détail facultatif"),
    "  sans sauce  "
  );
  await act(async () =>
    fireEvent.press(screen.getByLabelText("Analyser la photo"))
  );
  expect(onAnalyse).toHaveBeenCalledWith(
    "compressed-photo",
    "sans sauce",
    shot.depth
  );
});

it("waits for compression and sends only once after repeated taps", async () => {
  let finish!: (value: { base64: string }) => void;
  mockSave.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const onAnalyse = jest.fn();
  await render(
    <PhotoConfirmation
      shot={shot}
      onAnalyse={onAnalyse}
      onRetake={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await act(async () => {});
  await fireEvent.press(screen.getByLabelText("Analyser la photo"));
  await fireEvent.press(screen.getByLabelText("Analyser la photo"));
  expect(onAnalyse).not.toHaveBeenCalled();
  await act(async () => finish({ base64: "ready" }));
  expect(onAnalyse).toHaveBeenCalledTimes(1);
  expect(onAnalyse).toHaveBeenCalledWith("ready", undefined, shot.depth);
});

it("does not send an abandoned photo when compression finishes", async () => {
  let finish!: (value: { base64: string }) => void;
  mockSave.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const onAnalyse = jest.fn();
  const onRetake = jest.fn();
  await render(
    <PhotoConfirmation
      shot={shot}
      onAnalyse={onAnalyse}
      onRetake={onRetake}
      onClose={jest.fn()}
    />
  );
  await act(async () => {});
  await fireEvent.press(screen.getByLabelText("Analyser la photo"));
  await fireEvent.press(screen.getByLabelText("Reprendre la photo"));
  await act(async () => finish({ base64: "discarded" }));
  expect(onRetake).toHaveBeenCalledTimes(1);
  expect(onAnalyse).not.toHaveBeenCalled();
});

it("does not send after leaving the screen", async () => {
  let finish!: (value: { base64: string }) => void;
  mockSave.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const onAnalyse = jest.fn();

  const view = await render(
    <PhotoConfirmation
      shot={shot}
      onAnalyse={onAnalyse}
      onRetake={jest.fn()}
      onClose={jest.fn()}
    />
  );

  await act(async () => {});
  await fireEvent.press(screen.getByLabelText("Analyser la photo"));
  await view.unmount();
  await act(async () => finish({ base64: "discarded" }));
  expect(onAnalyse).not.toHaveBeenCalled();
});

it.each([undefined, new Error("compression_failed")])(
  "keeps a failed preparation on screen without sending: %s",
  async (failure) => {
    if (failure) {
      mockSave.mockRejectedValue(failure);
    } else {
      mockSave.mockResolvedValue({});
    }
    const onAnalyse = jest.fn();
    await render(
      <PhotoConfirmation
        shot={shot}
        onAnalyse={onAnalyse}
        onRetake={jest.fn()}
        onClose={jest.fn()}
      />
    );
    await act(async () => {});
    expect(screen.getByRole("alert")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Analyser la photo"));
    expect(onAnalyse).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Reprendre la photo")).toBeEnabled();
  }
);
