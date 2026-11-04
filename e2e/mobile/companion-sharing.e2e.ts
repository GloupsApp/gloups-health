import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { test } from "@e2e-dev/mobile";
import { appleHealthDaySchema, healthStoragePurpose } from "@gloups/contracts";
import { credentials, expect } from "e2e";

import { companionTabs } from "./companion-tabs";
import { nativeButtons } from "./native-buttons";
import {
  nativeAccount,
  nativeCompanion,
  registerNativeAccount,
} from "./synthetic-account";

test("sharing can be declined, granted, and withdrawn independently of the diary", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const email = await registerNativeAccount("sharing");
  const companion = await nativeCompanion(email);
  await companion.submit({
    expectedSettingsRevision: 0,
    focus: null,
    kind: "settings",
    requestId: randomUUID(),
    storage: {
      granted: true,
      wordingVersion: healthStoragePurpose.wordingVersion,
    },
  });

  const storage = await companion.settings();
  const { button, tap } = nativeButtons(screen, platform);
  const account = nativeAccount({ app, platform, screen });
  const tab = companionTabs(screen, platform);
  const input = (name: string) => screen.getByRole("textbox", name).first();

  const press = async (label: string | RegExp) => {
    await screen.scrollUntilVisible(button(label));
    await tap(label);
  };

  await account.openSignedOut();
  await input("Email").fill(email);
  await expect(screen.getByDisplayValue(email).first()).toBeVisible();

  if (platform === "ios") {
    const password = process.env["E2E_USER_ADULT_PASSWORD"];
    assert.ok(password);
    await input("Password").tap();
    await input("Password").pressSequentially(password);
    await input("Password").press("Enter");
  } else {
    await input("Password").fill(credentials.user("adult").password);
    await device.dismissKeyboard();
  }

  await tap(/^Sign in$/iu);
  const today = screen.getByTestId("today-heading");
  await expect(today.or(button("Not Now"))).toBeVisible();

  if (await button("Not Now").isVisible()) {
    await tap("Not Now");
  }

  await expect(today).toBeVisible();
  await tab("Settings").tap();
  await press(/^Companion data sharing\b/u);
  await expect(screen.getByTestId("sharing-heading")).toBeVisible();
  await expect(
    screen.getByText("Gloups synthetic processor", { exact: true }).first()
  ).toBeVisible();
  await app.screenshot("synthetic-sharing-scope");
  await press("Keep sharing off");
  await expect(button("Allow synthetic processing")).toBeVisible();
  expect(await companion.sharing()).toMatchObject({
    generation: 1,
    state: "declined",
  });
  await press("Allow synthetic processing");
  await expect(button("Withdraw permission")).toBeVisible();
  expect(await companion.sharing()).toMatchObject({
    generation: 2,
    state: "granted",
  });
  await press("Preview companion context");
  const contextHeading = screen.getByTestId("companion-context-heading");
  await expect(contextHeading).toBeVisible();
  await tap("Previous context date");
  await expect(button("Next context date")).toBeVisible();
  const text = await screen.getByTestId("context-selected-date").textContent();
  assert.ok(text);
  const [date, timeZone] = text.split(" · ");
  const selection = appleHealthDaySchema.parse({ date, timeZone });
  await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      companion.submit({
        calendarDate: selection.date,
        consumedAt: `${selection.date}T12:00:00Z`,
        details: "Private synthetic details",
        expectedSettingsRevision: 1,
        kind: "create_meal",
        name: `Private synthetic meal ${index + 1}`,
        requestId: randomUUID(),
        timeZone: "Etc/UTC",
      })
    )
  );
  await tap("Refresh context");
  const fact = screen.getByText("Meals · 5", { exact: true }).first();
  await screen.scrollUntilVisible(fact);
  await expect(fact).toBeVisible();
  const preview = await companion.previewContext(selection);
  assert.equal(preview.state, "ready");
  expect(
    preview.days[0]?.facts.find(({ kind }) => kind === "meals")
  ).toMatchObject({
    truncated: true,
    value: 5,
  });
  await press("Show meal sources");

  const reference = screen
    .getByText(`Manual · ${selection.date}:meals:1`, { exact: true })
    .first();

  await screen.scrollUntilVisible(reference);
  await expect(reference).toBeVisible();
  await app.screenshot("synthetic-preview-sources");
  await screen.scrollUntilVisible(contextHeading, { direction: "up" });
  await press("Generate synthetic brief");

  const observation = screen
    .getByText(`Meals · 5 · ${selection.date}`, { exact: true })
    .first();

  await screen.scrollUntilVisible(observation);
  await expect(observation).toBeVisible();
  await press("Show brief sources for meals");
  await expect(button("Hide brief sources for meals")).toBeVisible();
  await expect(reference).toBeVisible();
  const brief = await companion.brief(selection);
  assert.equal(brief.state, "ready");
  expect(brief.contextRevision).toBe(preview.revision);
  expect(brief.observations).toMatchObject([
    {
      date: selection.date,
      kind: "meals",
      truncated: true,
      value: 5,
    },
  ]);
  await app.screenshot("synthetic-brief-sources");
  await press("Open saved conversation");
  await press("Show the evidence");

  const answer = screen
    .getByText("Here are the dated records that support the answer.", {
      exact: true,
    })
    .first();

  await screen.scrollUntilVisible(answer);
  await expect(answer).toBeVisible();
  await press("Show answer sources for meals");
  expect(await companion.conversation(brief.requestId)).toMatchObject({
    ...selection,
    briefRequestId: brief.requestId,
    exchanges: [
      {
        observations: [{ date: selection.date, kind: "meals", value: 5 }],
        question: "Show the evidence",
        state: "answered",
      },
    ],
    state: "ready",
  });
  await app.screenshot("saved-synthetic-conversation");

  await app.restart();
  await expect(today).toBeVisible();
  await tab("Settings").tap();
  await press(/^Companion data sharing\b/u);
  await press("Preview companion context");
  await expect(contextHeading).toBeVisible();
  await tap("Previous context date");
  await press("Open saved conversation");
  await screen.scrollUntilVisible(answer);
  await expect(answer).toBeVisible();
  await press("Clear conversation");
  await press("Confirm clear conversation");
  await expect(answer).toBeHidden();
  expect(await companion.conversation(brief.requestId)).toMatchObject({
    exchanges: [],
    generation: 1,
    state: "ready",
  });
  const mealView = await companion.meals(selection.date);
  const [removedMeal] = mealView.mealDay.meals;
  assert.ok(removedMeal);
  await companion.submit({
    calendarDate: selection.date,
    expectedMealRevision: removedMeal.revision,
    kind: "delete_meal",
    mealId: removedMeal.id,
    requestId: randomUUID(),
  });
  await screen.scrollUntilVisible(contextHeading, { direction: "up" });
  await tap("Refresh context");

  const outdated = screen
    .getByText(
      "This brief is outdated. Its records or sharing permission changed.",
      { exact: true }
    )
    .first();

  await screen.scrollUntilVisible(outdated);
  await expect(outdated).toBeVisible();
  await expect(observation).toBeHidden();
  await press("Open prior conversation");

  const prior = screen
    .getByText(
      "This brief is outdated. Refresh the brief to ask about current records.",
      { exact: true }
    )
    .first();

  await screen.scrollUntilVisible(prior);
  await expect(prior).toBeVisible();
  await expect(answer).toBeHidden();
  await app.screenshot("outdated-synthetic-brief");
  await screen.scrollUntilVisible(contextHeading, { direction: "up" });
  await press("Refresh synthetic brief");

  const corrected = screen
    .getByText(`Meals · 4 · ${selection.date}`, { exact: true })
    .first();

  await screen.scrollUntilVisible(corrected);
  await expect(corrected).toBeVisible();
  expect(await companion.brief(selection)).toMatchObject({
    observations: [{ kind: "meals", value: 4 }],
    replacesRequestId: brief.requestId,
    state: "ready",
  });
  await app.screenshot("refreshed-synthetic-brief");
  await screen.scrollUntilVisible(contextHeading, { direction: "up" });
  await tap("Back to data sharing");
  await expect(screen.getByTestId("sharing-heading")).toBeVisible();
  await press("Withdraw permission");
  await expect(button("Allow synthetic processing")).toBeVisible();
  expect(await companion.sharing()).toMatchObject({
    generation: 3,
    state: "declined",
  });
  expect(await companion.settings()).toEqual(storage);
  await tap("Back to Settings");
  await expect(screen.getByTestId("settings-heading")).toBeVisible();
  await tab("Today").tap();
  await expect(today).toBeVisible();
  await press("Browse recent days");
  await expect(screen.getByTestId("history-heading")).toBeVisible();
  await device.closeApp();
});
