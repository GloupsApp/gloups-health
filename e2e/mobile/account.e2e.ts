import assert from "node:assert/strict";

import { emailMessageSchema } from "@authentication/email-message.contract";
import { test } from "@e2e-dev/mobile";
import { credentials, expect } from "e2e";

import { nativeButtons } from "./native-buttons";

test("adult registers, verifies, signs in, relaunches and signs out", async ({
  app,
  device,
  platform,
  screen,
}) => {
  const adult = credentials.user("adult");
  const { button, tap } = nativeButtons(screen, platform);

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
      await expect(
        screen.getByText("Email verified. You can sign in now.")
      ).toBeVisible();
      await expect(button(/^Sign in$/iu)).toBeVisible();
    }
  };

  await app.open();

  if (platform === "ios" && (await button("Open").isVisible())) {
    await tap("Open");
  }

  if (platform === "android" && (await button("Allow").isVisible())) {
    await tap("Allow");
  }

  await expect(
    screen.getByText("Welcome to Gloups").or(screen.getByText("Today"))
  ).toBeVisible();

  if (await screen.getByText("Today").isVisible()) {
    await screen.scrollUntilVisible(button(/^Sign out$/iu));
    await tap(/^Sign out$/iu);
  }

  await expect(button(/^Create an account$/iu)).toBeVisible();
  await tap(/^Create an account$/iu);
  await expect(screen.getByText("Create your account")).toBeVisible();
  await screen.getByRole("textbox", "Email").fill(adult.username);

  if (platform === "ios") {
    await screen.getByRole("textbox", "Password").tap();
    await tap("Close");
  }

  await screen.getByRole("textbox", "Password").fill(adult.password);
  await (platform === "ios"
    ? screen.getByRole("textbox", "Password").press("Enter")
    : device.dismissKeyboard());
  await tap(/^Create account$/iu);

  if (platform === "ios") {
    await tap("Not Now");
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
  await device.openLink("gloups-health://verified");

  if (platform === "ios") {
    await expect(button(/^(?:Open|Sign in)$/iu)).toBeVisible();
  }

  if (platform === "ios" && (await button("Open").isVisible())) {
    await tap("Open");
  }

  await expect(button(/^Sign in$/iu)).toBeVisible();
  await screen.getByRole("textbox", "Email").fill(adult.username);
  await screen.getByRole("textbox", "Password").fill(adult.password);
  await (platform === "ios"
    ? screen.getByRole("textbox", "Password").press("Enter")
    : device.dismissKeyboard());
  await tap(/^Sign in$/iu);

  if (platform === "ios") {
    await expect(screen.getByText("Today").or(button("Not Now"))).toBeVisible();

    if (await button("Not Now").isVisible()) {
      await tap("Not Now");
    }
  }

  await expect(screen.getByText("Today")).toBeVisible();
  await app.screenshot("today-landing");
  const selected = screen.getByTestId("selected-day-context");
  const initialDay = await selected.textContent();
  expect(initialDay).toMatch(/^\d{4}-\d{2}-\d{2} · .+$/u);
  await tap(/^Previous day$/iu);
  await app.screenshot("today-previous-day");
  const previousDay = await selected.textContent();
  expect(previousDay).not.toBe(initialDay);
  await tap(/^Next day$/iu);
  await expect(selected).toHaveText(initialDay ?? "");

  const assertEmpty = async (description: string) => {
    await screen.scrollUntilVisible(screen.getByText(description));
    await expect(screen.getByText(description)).toBeVisible();
  };

  await assertEmpty("No sleep data is available for this day.");
  await assertEmpty("No movement data is available for this day.");
  await assertEmpty("No meal data is available for this day.");
  await assertEmpty("No check-in is available for this day.");
  await app.screenshot("today-empty-domains");

  const accountButton = button(/^Your account$/iu);
  await screen.scrollUntilVisible(accountButton);
  await tap("Your account");
  await expect(screen.getByTestId("account-email")).toHaveText(adult.username);
  await app.restart();
  await expect(screen.getByText("Today")).toBeVisible();
  await screen.scrollUntilVisible(accountButton);
  await tap("Your account");
  await expect(screen.getByTestId("account-email")).toHaveText(adult.username);
  const signOut = button(/^Sign out$/iu);
  await screen.scrollUntilVisible(signOut);
  await tap("Sign out");
  await expect(button(/^Sign in$/iu)).toBeVisible();
  await app.restart();
  await expect(button(/^Sign in$/iu)).toBeVisible();

  await tap(/^Forgot password\?$/iu);
  await screen.getByRole("textbox", "Email").fill(adult.username);
  await (platform === "ios"
    ? screen.getByRole("textbox", "Email").press("Enter")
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
