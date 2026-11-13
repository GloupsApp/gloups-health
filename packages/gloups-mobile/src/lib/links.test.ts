import { Alert, Linking } from "react-native";

import { openAppSettings, openLink, writeTo } from "./links";
import { pause } from "./pause";

/** Lets a refused link's catch run before the test looks. */
const settle = () => pause(0);

describe("links", () => {
  afterEach(() => jest.restoreAllMocks());

  it("opens a link and leaves the fallback alone", async () => {
    jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const fallback = jest.fn();
    openLink("https://gloups.app/privacy", fallback);
    await settle();
    expect(fallback).not.toHaveBeenCalled();
  });

  it("turns a refused link into the fallback, never a rejection", async () => {
    jest
      .spyOn(Linking, "openURL")
      .mockRejectedValue(new Error("Unable to open URL"));
    const fallback = jest.fn();
    openLink("mailto:hello@gloups.app", fallback);
    await settle();
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it("shows the address when no mail app can take it", async () => {
    jest
      .spyOn(Linking, "openURL")
      .mockRejectedValue(new Error("Unable to open URL"));
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => null);

    writeTo("hello@gloups.app", "Contact us");
    await settle();
    expect(alert).toHaveBeenCalledWith("Contact us", "hello@gloups.app");
  });

  it("swallows a refused settings page", async () => {
    jest
      .spyOn(Linking, "openSettings")
      .mockRejectedValue(new Error("Unable to open app settings"));
    openAppSettings();
    await settle();
  });
});
