import { renderRouter, screen } from "expo-router/testing-library";
import { Platform, Text } from "react-native";

import HealthSettingsScreen from "../../app/settings/health";
import { setHealthBridge } from "./bridge";
import { healthStoreOffered } from "./offered";

const Home = () => <Text>home</Text>;

/** The settings screen inside a real router, with home one redirect away. */
const openHealthSettings = () =>
  renderRouter(
    { index: Home, "settings/health": HealthSettingsScreen },
    { initialUrl: "/settings/health" }
  );

beforeEach(() => {
  setHealthBridge(null);
});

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
  it("leaves for home on Android instead of offering a store that cannot work", async () => {
    jest.replaceProperty(Platform, "OS", "android");

    const router = await openHealthSettings();

    expect(await screen.findByText("home")).toBeTruthy();
    expect(router.getPathname()).toBe("/");
    expect(screen.queryByText("Health Connect")).toBeNull();
  });

  it("still shows Apple Health on iOS", async () => {
    jest.replaceProperty(Platform, "OS", "ios");

    const router = await openHealthSettings();

    expect(await screen.findByText("Apple Santé")).toBeTruthy();
    expect(router.getPathname()).toBe("/settings/health");
  });
});
