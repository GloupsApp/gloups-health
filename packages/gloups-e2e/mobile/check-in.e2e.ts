import { randomUUID } from "node:crypto";

import { test } from "@e2e-dev/mobile";
import { healthStoragePurpose } from "@gloups/shared/contracts";
import { credentials, expect } from "e2e";

import { companionTabs } from "./companion-tabs";
import { nativeButtons } from "./native-buttons";
import {
  nativeAccount,
  nativeCompanion,
  registerNativeAccount,
} from "./synthetic-account";

test("a note-free check-in persists through restart and new sessions and stays account-owned", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const adult = credentials.user("adult");
  const alice = await registerNativeAccount("check-in-alice");
  const bob = await registerNativeAccount("check-in-bob");
  const client = await nativeCompanion(alice);
  await client.submit({
    expectedSettingsRevision: 0,
    focus: null,
    kind: "settings",
    requestId: randomUUID(),
    storage: {
      granted: true,
      wordingVersion: healthStoragePurpose.wordingVersion,
    },
  });
  const { button, tap } = nativeButtons(screen, platform);
  const account = nativeAccount({ app, platform, screen });

  const input = (name: string) =>
    platform === "ios"
      ? screen.getByRole("textbox", name).first()
      : screen.getByRole("textbox", name);

  const press = async (label: string) => {
    await screen.scrollUntilVisible(button(label));
    await tap(label);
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

  const expectRecord = async () => {
    await screen.scrollUntilVisible(screen.getByTestId("check-in-energy"));
    await expect(screen.getByTestId("check-in-energy")).toHaveAccessibleName(
      "Energy 2 of 5."
    );
    await screen.scrollUntilVisible(screen.getByTestId("check-in-mood"));
    await expect(screen.getByTestId("check-in-mood")).toHaveAccessibleName(
      "Mood 4 of 5."
    );
    await press("Recording details");
    await screen.scrollUntilVisible(screen.getByTestId("check-in-observed-at"));
    await expect(screen.getByTestId("check-in-observed-at")).toBeVisible();
    await screen.scrollUntilVisible(screen.getByTestId("check-in-recorded-at"));
    await expect(screen.getByTestId("check-in-recorded-at")).toBeVisible();
    await expect(screen.getByTestId("check-in-note")).toHaveCount(0);
    await screen.scrollUntilVisible(button("Recording details"), {
      direction: "up",
    });
    await tap("Recording details");
  };

  await account.openSignedOut();
  await signIn(alice);

  if (platform === "android") {
    const unavailable = screen
      .getByText("Apple Health is unavailable on this device.")
      .first();

    await screen.scrollUntilVisible(unavailable);
    await expect(unavailable).toBeVisible();
    await screen.scrollUntilVisible(button("Add a check-in"), {
      direction: "up",
    });
  }

  await press("Add a check-in");
  await press("Energy 2 of 5");
  await press("Mood 4 of 5");
  await app.screenshot("check-in-explicit-draft");
  await press("Save check-in");
  await screen.scrollUntilVisible(screen.getByText("Check-in saved.").first());
  await expect(screen.getByText("Check-in saved.").first()).toBeVisible();
  await expectRecord();
  await app.screenshot("check-in-committed");
  await app.restart();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await expectRecord();
  await account.signOut();
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await signIn(bob);
  await expect(
    companionTabs(screen, platform)("Settings")
  ).toHaveAccessibleName("Settings");
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await expect(screen.getByTestId("check-in-energy")).toHaveCount(0);
  await app.screenshot("check-in-other-account");
  await account.signOut();
  await signIn(alice);
  await expectRecord();
  await app.screenshot("check-in-new-session");
  await account.signOut();
});
