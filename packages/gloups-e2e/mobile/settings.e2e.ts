import assert from "node:assert/strict";

import { test } from "@e2e-dev/mobile";
import { credentials, expect } from "e2e";

import { companionTabs } from "./companion-tabs";
import { nativeButtons } from "./native-buttons";
import { nativeAccount, registerNativeAccount } from "./synthetic-account";

test("focus and storage decisions survive restart and remain isolated across accounts", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const adult = credentials.user("adult");
  const alice = await registerNativeAccount("settings-alice");
  const bob = await registerNativeAccount("settings-bob");
  const { button, tap } = nativeButtons(screen, platform);
  const account = nativeAccount({ app, platform, screen });
  const tab = companionTabs(screen, platform);

  const input = (name: string) =>
    platform === "ios"
      ? screen.getByRole("textbox", name).first()
      : screen.getByRole("textbox", name);

  const press = async (label: string) => {
    await screen.scrollUntilVisible(button(label));
    await tap(label);
  };

  const continueToStorage = async () => {
    const label = "Continue to storage";

    if (platform !== "android") {
      await press(label);

      return;
    }

    const control = button(label);
    await screen.scrollUntilVisible(control);
    const bounds = await control.boundingBox();
    assert.ok(bounds, "Continue to storage must have a visible touch target");
    await screen.tapAt({
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    });
  };

  const signIn = async (email: string) => {
    await input("Email").fill(email);
    await input("Password").fill(adult.password);
    await (platform === "ios"
      ? input("Password").press("Enter")
      : device.dismissKeyboard());
    await tap(/^Sign in$/iu);

    if (platform === "ios") {
      await expect(
        screen.getByTestId("today-heading").or(button("Not Now"))
      ).toBeVisible();

      if (await button("Not Now").isVisible()) {
        await tap("Not Now");
      }
    }

    await expect(screen.getByTestId("today-heading")).toBeVisible();
  };

  const settings = async () => {
    await tab("Settings").tap();
    await screen.scrollUntilVisible(screen.getByTestId("storage-decision"));
    await expect(screen.getByTestId("storage-decision")).toBeVisible();
  };

  await account.openSignedOut();
  await signIn(alice);
  await settings();
  await press("Set up focus and storage");
  await press("Skip focus");
  await press("Decline health-record storage");
  await screen.scrollUntilVisible(screen.getByTestId("storage-decision"), {
    direction: "up",
  });
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "Health-record storage is off."
  );
  await app.screenshot("storage-declined");

  await app.restart();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await settings();
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "Health-record storage is off."
  );
  await screen.scrollUntilVisible(
    screen.getByText("No focus selected.").first(),
    {
      direction: "up",
    }
  );
  await expect(screen.getByText("No focus selected.").first()).toBeVisible();
  await press("Change focus and storage");
  await press("Sleep consistency");
  await continueToStorage();
  await tab("Today").tap();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await tab("Settings").tap();
  await press("Allow health-record storage");
  await screen.scrollUntilVisible(screen.getByTestId("storage-decision"), {
    direction: "up",
  });
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "Health-record storage is allowed."
  );
  await app.screenshot("storage-granted");
  await press("Change focus and storage");
  await press("Everyday movement");
  await continueToStorage();
  await press("Withdraw health-record storage");
  await screen.scrollUntilVisible(screen.getByTestId("storage-decision"), {
    direction: "up",
  });
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "Health-record storage is off."
  );
  await app.screenshot("storage-withdrawn");

  await app.restart();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await settings();
  await screen.scrollUntilVisible(
    screen.getByText("Everyday movement").first(),
    {
      direction: "up",
    }
  );
  await expect(screen.getByText("Everyday movement").first()).toBeVisible();
  await screen.scrollUntilVisible(screen.getByTestId("storage-decision"));
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "Health-record storage is off."
  );
  await account.signOut();
  await signIn(bob);
  await settings();
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "No storage decision recorded."
  );
  await screen.scrollUntilVisible(
    screen.getByText("No focus selected.").first(),
    {
      direction: "up",
    }
  );
  await expect(screen.getByText("No focus selected.").first()).toBeVisible();
  await app.screenshot("settings-isolated-account");
  await account.signOut();
  await signIn(alice);
  await settings();
  await screen.scrollUntilVisible(
    screen.getByText("Everyday movement").first(),
    {
      direction: "up",
    }
  );
  await expect(screen.getByText("Everyday movement").first()).toBeVisible();
  await screen.scrollUntilVisible(screen.getByTestId("storage-decision"));
  await expect(screen.getByTestId("storage-decision")).toHaveText(
    "Health-record storage is off."
  );
  await account.signOut();
});
