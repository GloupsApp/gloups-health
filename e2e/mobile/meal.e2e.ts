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

test("a past meal can be saved, corrected, reopened after restart, and removed", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const email = await registerNativeAccount("meal");
  const client = await nativeCompanion(email);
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
  const input = (name: string) => screen.getByRole("textbox", name).first();

  const press = async (label: string) => {
    await screen.scrollUntilVisible(button(label));
    await tap(label);
  };

  const fill = async (label: string, value: string) => {
    const field = input(label);
    await screen.scrollUntilVisible(field);
    await field.fill(value);
    await (platform === "ios"
      ? field.press("Enter")
      : device.dismissKeyboard());
  };

  await account.openSignedOut();
  await input("Email").fill(email);
  await (platform === "ios"
    ? input("Email").press("Enter")
    : device.dismissKeyboard());
  await input("Password").fill(credentials.user("adult").password);
  await (platform === "ios"
    ? input("Password").press("Enter")
    : device.dismissKeyboard());
  await tap(/^Sign in$/iu);
  const today = screen.getByTestId("today-heading");
  await expect(today.or(button("Not Now"))).toBeVisible();

  if (await button("Not Now").isVisible()) {
    await tap("Not Now");
  }

  await expect(today).toBeVisible();
  await tap("Previous day");

  const context = await screen
    .getByTestId("selected-day-context")
    .textContent();

  assert.ok(context);

  const { date } = companionDayParamsSchema.parse({
    date: context.split(" · ")[0],
  });

  await press("Add a meal");
  await fill("Meal name", "Synthetic soup");
  await fill("Time eaten (HH:MM)", "12:30");
  await press("Save meal");

  if (process.env["GLOUPS_NATIVE_MEAL_RETRY"] === "1") {
    const draft = screen.getByTestId("meal-draft");
    await screen.scrollUntilVisible(button("Retry meal change"));
    await expect(draft).toBeVisible();
    await expect(
      screen.getByText(
        "Couldn't confirm the change. Retry when you're connected."
      )
    ).toBeVisible();
    const interrupted = await client.meals(date);
    expect(interrupted.mealDay.meals).toHaveLength(0);
    await app.screenshot("meal-draft-after-interruption");
    await tap("Retry meal change");
  }

  await screen.scrollUntilVisible(screen.getByText("Synthetic soup").first(), {
    direction: "up",
  });
  await expect(screen.getByText("Synthetic soup").first()).toBeVisible();
  const { mealDay: created } = await client.meals(date);
  expect(created.meals).toHaveLength(1);
  expect(created.meals).toMatchObject([
    { name: "Synthetic soup", revision: 1 },
  ]);
  await app.screenshot("past-meal-committed");
  await press("Edit Synthetic soup");
  await fill("Meal name", "Synthetic lentil soup");
  await press("Save meal");
  await screen.scrollUntilVisible(
    screen.getByText("Synthetic lentil soup").first(),
    { direction: "up" }
  );
  await expect(screen.getByText("Synthetic lentil soup").first()).toBeVisible();
  const edited = await client.meals(date);
  expect(edited.mealDay.meals).toMatchObject([
    { name: "Synthetic lentil soup", revision: 2 },
  ]);

  await press("Edit Synthetic lentil soup");
  await press("Add portion or nutrition");
  await press("Per portion on label");
  await press("g");
  await fill("Amount eaten", "125");
  await fill("Amount on label (g)", "100");
  await fill("Energy (kcal)", "80");
  await press("Save meal");
  const recordedEnergy = screen.getByText("Energy · 100 kcal");
  await screen.scrollUntilVisible(recordedEnergy);
  await expect(recordedEnergy).toBeVisible();
  await screen.scrollUntilVisible(button("Show meal contributions"));
  await app.screenshot("meal-portion-total");
  await screen.scrollUntilVisible(button("Edit Synthetic lentil soup"), {
    direction: "up",
  });
  await tap("Edit Synthetic lentil soup");
  await fill("Amount eaten", "200");
  await press("Save meal");
  const updatedEnergy = screen.getByText("Energy · 160 kcal");
  await screen.scrollUntilVisible(updatedEnergy);
  await expect(updatedEnergy).toBeVisible();

  await app.restart();
  await expect(today).toBeVisible();
  await tap("Previous day");
  await screen.scrollUntilVisible(button("Show meal contributions"));
  await expect(updatedEnergy).toBeVisible();
  await tap("Remove Synthetic lentil soup");
  await tap("Remove");
  await expect(
    screen.getByText("No meals recorded for this day.")
  ).toBeVisible();
  const removed = await client.meals(date);
  expect(removed.mealDay.meals).toEqual([]);
  await account.signOut();
});
