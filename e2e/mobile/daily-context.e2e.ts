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
  nativeAppleHealth,
  nativeCompanion,
  registerNativeAccount,
} from "./synthetic-account";

const seedDay = async (email: string, date: string) => {
  const companion = await nativeCompanion(email);
  const appleHealth = await nativeAppleHealth(email);
  const { signal } = new AbortController();
  const timeZone = "Etc/UTC";
  const noon = `${date}T12:00:00Z`;

  await companion.submit({
    calendarDate: date,
    energy: 4,
    expectedDayRevision: 0,
    expectedSettingsRevision: 1,
    kind: "create_check_in",
    mood: 3,
    observedAt: noon,
    requestId: randomUUID(),
    timeZone,
  });
  await companion.submit({
    calendarDate: date,
    consumedAt: noon,
    details: null,
    expectedSettingsRevision: 1,
    kind: "create_meal",
    name: "Synthetic lunch",
    requestId: randomUUID(),
    timeZone,
  });
  const deviceId = randomUUID();

  const status = await appleHealth.changeConnection(
    {
      deviceId,
      expectedGeneration: null,
      expectedSettingsRevision: 1,
      kind: "connect",
    },
    signal
  );

  assert.equal(status.state, "available");
  assert.equal(status.connection?.phase, "active");

  const batch = {
    deviceId,
    expectedRevision: 0,
    expectedSettingsRevision: 1,
    generation: status.connection.generation,
    removed: [],
    replaceSince: null,
  };

  const observation = {
    recordedAt: noon,
    source: {
      id: "daily.fixture",
      name: "Synthetic watch",
      productType: "Watch",
    },
    timeZone,
  };

  const activity = {
    ...observation,
    endsAt: `${date}T12:30:00Z`,
    startsAt: noon,
  };

  await appleHealth.sync(
    {
      ...batch,
      added: [
        {
          ...observation,
          endsAt: `${date}T08:00:00Z`,
          id: randomUUID(),
          stage: "asleep",
          startsAt: `${date}T01:00:00Z`,
        },
      ],
      anchor: "daily-synthetic-sleep",
      stream: "sleep",
    },
    signal
  );
  await appleHealth.sync(
    {
      ...batch,
      added: [
        {
          ...activity,
          id: randomUUID(),
          kind: "steps",
          unit: "count",
          value: 1200,
        },
      ],
      anchor: "daily-synthetic-steps",
      stream: "steps",
    },
    signal
  );
  await appleHealth.sync(
    {
      ...batch,
      added: [
        {
          ...activity,
          id: randomUUID(),
          kind: "exercise",
          unit: "minutes",
          value: 0,
        },
      ],
      anchor: "daily-synthetic-exercise",
      stream: "exercise",
    },
    signal
  );
  await appleHealth.sync(
    {
      ...batch,
      added: [
        {
          ...activity,
          activity: "running",
          distanceMeters: null,
          energyKcal: null,
          id: randomUUID(),
          originalType: 37,
        },
      ],
      anchor: "daily-synthetic-workout",
      stream: "workout",
    },
    signal
  );
};

test("Today and recent days share a full synthetic day and its source records", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const email = await registerNativeAccount("daily");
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

  const { button, tap } = nativeButtons(screen, platform);
  const account = nativeAccount({ app, platform, screen });
  const input = (name: string) => screen.getByRole("textbox", name).first();

  await account.openSignedOut();

  if (platform === "ios") {
    const password = process.env["E2E_USER_ADULT_PASSWORD"];
    assert.ok(password);
    await input("Email").pressSequentially(email);
    await input("Password").tap();
    await input("Password").pressSequentially(password);
  } else {
    await input("Email").fill(email);
    await device.dismissKeyboard();
    await input("Password").fill(credentials.user("adult").password);
  }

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

  const selection = await screen
    .getByTestId("selected-day-context")
    .textContent();

  assert.ok(selection);

  const { date } = companionDayParamsSchema.parse({
    date: selection.split(" · ")[0],
  });

  await seedDay(email, date);
  await tap("Next day");
  await tap("Previous day");

  const expectFact = async (text: string | RegExp) => {
    const fact = screen.getByText(text, { exact: true }).first();
    await screen.scrollUntilVisible(fact);
    await expect(fact).toBeVisible();
  };

  await expectFact("Check-in · Energy 4/5 · Mood 3/5");
  await expectFact("Meals · 1 recorded");
  await tap("Show meal sources");
  await expect(button("Hide meal sources")).toBeVisible();
  await expectFact("Synthetic lunch");
  await app.screenshot("daily-manual-provenance");
  await tap("Hide meal sources");
  await expectFact("Asleep · 420 min · In bed · No data");
  await expectFact(/^Steps · 1.?200 steps$/u);
  await expectFact("Active energy · No data");
  await expectFact("Exercise · 0 min");
  await expectFact("1 recorded");

  await screen.scrollUntilVisible(button("Show workout sources"));
  await tap("Show workout sources");
  await expect(button("Hide workout sources")).toBeVisible();
  const source = screen.getByText("Synthetic watch", { exact: true }).first();
  await screen.scrollUntilVisible(source);
  await expect(source).toBeVisible();
  await app.screenshot("daily-workout-provenance");

  const browse = "Browse recent days";
  await screen.scrollUntilVisible(today, { direction: "up" });
  await tap(browse);
  const history = screen.getByTestId("history-heading");
  await expect(history).toBeVisible();
  const period = screen.getByTestId("history-period");
  const previousPeriod = await period.textContent();
  assert.ok(previousPeriod);
  await tap("Last 14 days");
  await expect(
    screen.getByRole("button", "Last 14 days", { selected: true })
  ).toBeVisible();
  const longerPeriod = await period.textContent();
  assert.ok(longerPeriod);
  assert.notEqual(longerPeriod, previousPeriod);

  const selected =
    /^Open .*Asleep · 420 min · partial records.*Steps · 1.?200 steps.*Meals · 1 recorded.*Mood · 3\/5$/u;

  const empty =
    /^Open .*Asleep · No record.*Steps · No record.*Meals · No record.*Mood · No record$/u;

  await expect(button(empty).first()).toBeVisible();
  await screen.scrollUntilVisible(button(selected));
  await expect(button(selected)).toBeVisible();
  await app.screenshot("recent-days-comparison");
  await tap(selected);
  await expect(today).toBeVisible();
  await expect(screen.getByTestId("selected-day-context")).toHaveText(
    selection
  );
  await expectFact("Meals · 1 recorded");

  await companion.submit({
    calendarDate: date,
    expectedDayRevision: 1,
    kind: "delete_check_in",
    requestId: randomUUID(),
  });
  await screen.scrollUntilVisible(today, { direction: "up" });
  await tap(browse);
  await expect(period).toHaveText(longerPeriod);

  const revised =
    /^Open .*Asleep · 420 min · partial records.*Steps · 1.?200 steps.*Meals · 1 recorded.*Mood · No record$/u;

  await screen.scrollUntilVisible(button(revised));
  await expect(button(revised)).toBeVisible();
  await tap(revised);
  await expect(today).toBeVisible();
  await expect(screen.getByTestId("selected-day-context")).toHaveText(
    selection
  );
  await expectFact("Check-in · No record");
  await device.closeApp();
});
