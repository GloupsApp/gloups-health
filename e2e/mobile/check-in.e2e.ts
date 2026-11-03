import { randomUUID } from "node:crypto";

import { test } from "@e2e-dev/mobile";
import { healthStoragePurpose } from "@gloups/contracts";
import { credentials, expect } from "e2e";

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

  const press = async (label: string) => {
    await screen.scrollUntilVisible(button(label));
    await tap(label);
  };

  const signIn = async (email: string) => {
    await screen.getByRole("textbox", "Email").fill(email);
    await screen.getByRole("textbox", "Password").fill(adult.password);
    await (platform === "ios"
      ? screen.getByRole("textbox", "Password").press("Enter")
      : device.dismissKeyboard());
    await tap(/^Sign in$/iu);

    if (platform === "ios") {
      await expect(
        screen.getByText("Today").or(button("Not Now"))
      ).toBeVisible();

      if (await button("Not Now").isVisible()) {
        await tap("Not Now");
      }
    }

    await expect(screen.getByText("Today")).toBeVisible();
  };

  const expectRecord = async () => {
    await screen.scrollUntilVisible(screen.getByTestId("check-in-energy"));
    await expect(screen.getByTestId("check-in-energy")).toHaveText(
      "Energy 2 of 5."
    );
    await expect(screen.getByTestId("check-in-mood")).toHaveText(
      "Mood 4 of 5."
    );
    await expect(screen.getByTestId("check-in-observed-at")).toBeVisible();
    await expect(screen.getByTestId("check-in-recorded-at")).toBeVisible();
    await expect(screen.getByTestId("check-in-note")).toHaveCount(0);
  };

  await account.openSignedOut();
  await signIn(alice);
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
  await expect(screen.getByText("Today")).toBeVisible();
  await expectRecord();
  await account.signOut();
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await signIn(bob);
  await screen.scrollUntilVisible(button("Settings"));
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await expect(screen.getByTestId("check-in-energy")).toHaveCount(0);
  await app.screenshot("check-in-other-account");
  await account.signOut();
  await signIn(alice);
  await expectRecord();
  await app.screenshot("check-in-new-session");
  await account.signOut();
});
