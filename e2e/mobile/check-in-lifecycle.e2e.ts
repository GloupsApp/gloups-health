import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { test } from "@e2e-dev/mobile";
import {
  companionDayParamsSchema,
  healthStoragePurpose,
} from "@gloups/contracts";
import { credentials, expect } from "e2e";

import { nativeButtons } from "./native-buttons";
import {
  nativeAccount,
  nativeCompanion,
  registerNativeAccount,
} from "./synthetic-account";

test("native check-in corrections, conflicts and removal reflect committed account state", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const adult = credentials.user("adult");
  const alice = await registerNativeAccount("lifecycle-alice");
  const bob = await registerNativeAccount("lifecycle-bob");
  const aliceClient = await nativeCompanion(alice);
  const bobClient = await nativeCompanion(bob);

  await Promise.all(
    [aliceClient, bobClient].map((client) =>
      client.submit({
        expectedSettingsRevision: 0,
        focus: null,
        kind: "settings",
        requestId: randomUUID(),
        storage: {
          granted: true,
          wordingVersion: healthStoragePurpose.wordingVersion,
        },
      })
    )
  );

  const { button, tap } = nativeButtons(screen, platform);
  const account = nativeAccount({ app, platform, screen });

  const press = async (label: string) => {
    await screen.scrollUntilVisible(button(label));
    await tap(label);
  };

  const input = (name: string) =>
    platform === "ios"
      ? screen.getByRole("textbox", name).first()
      : screen.getByRole("textbox", name);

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

  const notice = async (value: string) => {
    await screen.scrollUntilVisible(
      screen.getByTestId("check-in-commit-notice"),
      { direction: "up" }
    );
    await expect(screen.getByTestId("check-in-commit-notice")).toHaveText(
      value
    );
  };

  const record = async (energy: number, mood: number, note: string) => {
    await screen.scrollUntilVisible(screen.getByTestId("check-in-energy"));
    await expect(screen.getByTestId("check-in-energy")).toHaveAccessibleName(
      `Energy ${energy} of 5.`
    );
    await screen.scrollUntilVisible(screen.getByTestId("check-in-mood"));
    await expect(screen.getByTestId("check-in-mood")).toHaveAccessibleName(
      `Mood ${mood} of 5.`
    );
    await screen.scrollUntilVisible(screen.getByTestId("check-in-note"));
    await expect(screen.getByTestId("check-in-note")).toHaveText(note);
  };

  await account.openSignedOut();
  await signIn(alice);

  const context = await screen
    .getByTestId("selected-day-context")
    .textContent();

  assert.ok(context);

  const { date } = companionDayParamsSchema.parse({
    date: context.split(" · ")[0],
  });

  await press("Add a check-in");
  await press("Energy 2 of 5");
  await press("Mood 4 of 5");
  await press("Save check-in");
  await notice("Check-in saved.");
  const { day: before } = await aliceClient.day(date);
  assert.equal(before.state, "recorded");
  await press("Edit check-in");
  await expect(screen.getByTestId("check-in-edit-draft")).toBeVisible();
  await press("Energy 4 of 5");
  await press("Mood 2 of 5");
  await press("Add a note");

  const note =
    platform === "android"
      ? screen.getByTestId("check-in-note-input")
      : input("Optional check-in note");

  await screen.scrollUntilVisible(note);
  await note.fill("Corrected synthetic check-in");
  await device.dismissKeyboard();
  await press("Save changes");
  await notice("Check-in updated.");
  await record(4, 2, "Corrected synthetic check-in");
  const { day: edited } = await aliceClient.day(date);
  assert.equal(edited.state, "recorded");
  expect(edited.checkIn.observedAt).toBe(before.checkIn.observedAt);
  expect(edited.checkIn.recordedAt).toBe(before.checkIn.recordedAt);
  await app.screenshot("check-in-native-edited");
  await app.restart();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await record(4, 2, "Corrected synthetic check-in");
  await press("Edit check-in");
  await press("Energy 3 of 5");
  const current = await aliceClient.day(date);
  await aliceClient.submit({
    calendarDate: date,
    energy: 5,
    expectedDayRevision: current.day.revision,
    expectedSettingsRevision: current.settings.revision,
    kind: "edit_check_in",
    mood: 1,
    note: "Newer synthetic correction",
    requestId: randomUUID(),
  });
  await press("Save changes");
  await screen.scrollUntilVisible(button("Reload current day"), {
    direction: "up",
  });
  await expect(button("Reload current day")).toBeVisible();
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await app.screenshot("check-in-native-conflict");
  await press("Reload current day");
  await record(5, 1, "Newer synthetic correction");
  await expect(screen.getByTestId("home-settings-tab")).toHaveAccessibleName(
    "Settings"
  );
  await screen.getByTestId("home-settings-tab").tap();
  await screen.scrollUntilVisible(screen.getByTestId("storage-decision"));
  await expect(screen.getByTestId("storage-decision")).toBeVisible();
  await expect(screen.getByTestId("home-today-tab")).toHaveAccessibleName(
    "Back to Today"
  );
  await screen.getByTestId("home-today-tab").tap();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await expect(screen.getByTestId("selected-day-context")).toBeVisible();
  await expect(screen.getByTestId("selected-day-context")).toHaveText(context);
  await app.screenshot("today-context-after-settings");
  await account.signOut();
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await signIn(bob);
  await screen.scrollUntilVisible(button("Add a check-in"));
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await expect(screen.getByTestId("check-in-note")).toHaveCount(0);
  const bobView = await bobClient.day(date);
  expect(bobView.day.revision).toBe(0);
  await assert.rejects(
    bobClient.submit({
      calendarDate: date,
      energy: 1,
      expectedDayRevision: 3,
      expectedSettingsRevision: bobView.settings.revision,
      kind: "edit_check_in",
      mood: 1,
      requestId: randomUUID(),
    }),
    { code: "REVISION_CONFLICT", status: 409 }
  );
  await assert.rejects(
    bobClient.submit({
      calendarDate: date,
      expectedDayRevision: 3,
      kind: "delete_check_in",
      requestId: randomUUID(),
    }),
    { code: "REVISION_CONFLICT", status: 409 }
  );
  await app.screenshot("check-in-native-isolated-account");
  await account.signOut();
  await signIn(alice);
  await record(5, 1, "Newer synthetic correction");
  await press("Remove check-in");
  await expect(
    screen.getByTestId("check-in-removal-confirmation")
  ).toBeVisible();
  await app.screenshot("check-in-native-removal-confirmation");
  await press("Confirm removal");
  await notice("Check-in removed.");
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  const removed = await aliceClient.day(date);
  expect(removed.day).toEqual({
    date,
    revision: 4,
    state: "empty",
  });
  await app.screenshot("check-in-native-removed");
  await app.restart();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await screen.scrollUntilVisible(button("Add a check-in"));
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await expect(screen.getByTestId("check-in-note")).toHaveCount(0);
  const restored = await aliceClient.day(date);
  expect(restored.day.state).toBe("empty");
  await account.signOut();
});
