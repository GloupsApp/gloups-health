import assert from "node:assert/strict";

import { emailMessageSchema } from "@authentication/email-message.contract";
import { test } from "@e2e-dev/mobile";
import { credentials, expect } from "e2e";

import { companionTabs } from "./companion-tabs";
import { nativeButtons } from "./native-buttons";
import { nativeAccount } from "./synthetic-account";

test("adult registers, verifies, signs in, relaunches and signs out", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const adult = credentials.user("adult");
  const { button, tap } = nativeButtons(screen, platform);
  const account = nativeAccount({ app, platform, screen });
  const tab = companionTabs(screen, platform);

  const input = (name: string) =>
    platform === "ios"
      ? screen.getByRole("textbox", name).first()
      : screen.getByRole("textbox", name);

  const fillFreshInput = (name: "Email" | "Password") => {
    const field = input(name);

    if (platform !== "ios") {
      return field.fill(name === "Email" ? adult.username : adult.password);
    }

    // Typing bypasses the iOS select-and-delete step. Army only accepts plain
    // text here, so use the synthetic fixture.
    assert.ok(adult.username.endsWith("@example.test"));

    const text =
      name === "Email"
        ? adult.username
        : process.env["E2E_USER_ADULT_PASSWORD"];

    assert.ok(text);

    return field.pressSequentially(text);
  };

  const openAuthLink = async (url: string, heading: string) => {
    await device.openLink(url);
    const destination = screen.getByText(heading).first();

    if (platform === "ios") {
      await expect(destination.or(button("Open"))).toBeVisible();

      if (await button("Open").isVisible()) {
        await tap("Open");
      }
    }

    await expect(destination).toBeVisible();

    if (heading === "Welcome to Gloups") {
      const message = screen.getByTestId("auth-link-message").first();

      await expect(message).toBeVisible();
      await expect(message).toHaveText("Email verified. You can sign in now.");
      await expect(button(/^Sign in$/iu)).toBeVisible();
    }
  };

  await account.openSignedOut();

  await expect(button(/^Create an account$/iu)).toBeVisible();
  await tap(/^Create an account$/iu);
  await expect(screen.getByText("Create your account")).toBeVisible();
  await fillFreshInput("Email");

  if (platform === "ios") {
    await input("Password").tap();

    if (await button("Close").isVisible()) {
      await tap("Close");
    }
  }

  await fillFreshInput("Password");
  await (platform === "ios"
    ? input("Password").press("Enter")
    : device.dismissKeyboard());
  await tap(/^Create account$/iu);

  if (platform === "ios") {
    await expect(
      screen.getByText("Check your email").or(button("Not Now"))
    ).toBeVisible();

    if (await button("Not Now").isVisible()) {
      await tap("Not Now");
    }
  }

  await expect(screen.getByText("Check your email")).toBeVisible();
  const token = process.env["EMAIL_DELIVERY_TOKEN"];
  assert.ok(token);

  const messages = await fetch("http://127.0.0.1:4346/messages", {
    headers: { authorization: `Bearer ${token}` },
  });

  const emails = emailMessageSchema.array().parse(await messages.json());

  const message = emails.find(
    (email) =>
      email.recipient === adult.username && email.kind === "verification"
  );

  assert.ok(message, "The real API must deliver a verification email");
  const verification = await fetch(message.url, { redirect: "manual" });
  expect(verification.status).toBe(302);
  expect(verification.headers.get("location")).toBe("gloups-health://verified");
  await openAuthLink("gloups-health://verified", "Welcome to Gloups");

  await fillFreshInput("Email");
  await fillFreshInput("Password");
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
  await app.screenshot("today-landing");
  const selected = screen.getByTestId("selected-day-context");
  const initialDay = await selected.textContent();
  expect(initialDay).toMatch(/^\d{4}-\d{2}-\d{2} · .+$/u);
  await tap(/^Previous day$/iu);
  await app.screenshot("today-previous-day");
  const previousDay = await selected.textContent();
  expect(previousDay).not.toBe(initialDay);
  await tab("Settings").tap();
  await expect(screen.getByTestId("settings-heading")).toBeVisible();
  await tap("Your account");
  await expect(screen.getByTestId("account-email")).toHaveText(adult.username);
  await tap("Back");
  await expect(screen.getByTestId("settings-heading")).toBeVisible();
  await tab("Today").tap();
  await expect(selected).toHaveText(previousDay ?? "");
  await tap(/^Next day$/iu);
  await expect(selected).toHaveText(initialDay ?? "");

  const assertEmpty = async (description: string) => {
    await screen.scrollUntilVisible(screen.getByLabel(description));
    await expect(screen.getByLabel(description)).toBeVisible();
  };

  await assertEmpty("No sleep data is available for this day.");
  await assertEmpty("No movement data is available for this day.");
  await assertEmpty("No meal data is available for this day.");
  await screen.scrollUntilVisible(
    screen.getByTestId("check-in-storage-required"),
    {
      direction: "up",
    }
  );
  await expect(screen.getByTestId("check-in-storage-required")).toHaveText(
    "Choose whether to allow health-record storage in Settings before adding a check-in."
  );
  await expect(screen.getByTestId("check-in-record")).toHaveCount(0);
  await app.screenshot("today-empty-domains");

  const accountButton = button(/^Your account$/iu);
  await screen.scrollUntilVisible(accountButton, { direction: "up" });
  await tap("Your account");
  await expect(screen.getByTestId("account-email")).toHaveText(adult.username);
  await app.restart();
  await expect(screen.getByTestId("today-heading")).toBeVisible();
  await screen.scrollUntilVisible(accountButton, { direction: "up" });
  await tap("Your account");
  await expect(screen.getByTestId("account-email")).toHaveText(adult.username);
  await account.signOut();
  await expect(button(/^Sign in$/iu)).toBeVisible();
  await app.restart();
  await expect(button(/^Sign in$/iu)).toBeVisible();

  await tap(/^Forgot password\?$/iu);
  await fillFreshInput("Email");
  await (platform === "ios"
    ? input("Email").press("Enter")
    : device.dismissKeyboard());
  await tap(/^Send reset link$/iu);
  await expect(
    screen.getByText(
      "If this email has a password, a reset link is on its way."
    )
  ).toBeVisible();

  const resetMessages = await fetch("http://127.0.0.1:4346/messages", {
    headers: { authorization: `Bearer ${token}` },
  });

  const resetEmail = emailMessageSchema
    .array()
    .parse(await resetMessages.json())
    .find(
      (email) =>
        email.recipient === adult.username && email.kind === "password-reset"
    );

  assert.ok(resetEmail);
  const reset = await fetch(resetEmail.url, { redirect: "manual" });
  expect(reset.status).toBe(302);
  const resetUrl = reset.headers.get("location");
  assert.ok(resetUrl);

  await openAuthLink(resetUrl, "Choose a new password");
  await tap(/^Back to sign in$/iu);
  await expect(button(/^Sign in$/iu)).toBeVisible();
  await openAuthLink(resetUrl, "Choose a new password");
  await openAuthLink("gloups-health://verified", "Welcome to Gloups");
});
