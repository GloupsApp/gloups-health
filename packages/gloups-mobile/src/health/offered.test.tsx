import { render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";

import { healthStoreOffered } from "./offered";

jest.mock("expo-router", () => {
  const { Text: RouteText } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    Redirect: ({ href }: { href: string }) => (
      <RouteText>{`redirect ${href}`}</RouteText>
    ),
    router: { back: jest.fn(), push: jest.fn() },
  };
});

jest.mock("./bridge", () => ({ getHealthBridge: () => null }));

afterEach(() => {
  jest.restoreAllMocks();
});

describe("healthStoreOffered", () => {
  it("offers Apple Health on iOS", () => {
    jest.replaceProperty(Platform, "OS", "ios");
    expect(healthStoreOffered()).toBe(true);
  });

  it("offers no health store on Android, which ships without Health Connect", () => {
    jest.replaceProperty(Platform, "OS", "android");
    expect(healthStoreOffered()).toBe(false);
  });
});

describe("the health settings route", () => {
  let HealthSettingsScreen: () => React.JSX.Element;

  // The screen pulls in the API client and the stores: loading it once is slow.
  beforeAll(() => {
    HealthSettingsScreen = (
      require("../../app/settings/health") as {
        default: () => React.JSX.Element;
      }
    ).default;
  }, 30_000);

  it("leaves for home on Android instead of offering a store that cannot work", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    await render(<HealthSettingsScreen />);
    expect(screen.getByText("redirect /")).toBeTruthy();
    expect(screen.queryByText("Health Connect")).toBeNull();
  });

  it("still shows Apple Health on iOS", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    await render(<HealthSettingsScreen />);
    expect(await screen.findByText("Apple Santé")).toBeTruthy();
    expect(screen.queryByText(/redirect/)).toBeNull();
  });
});
