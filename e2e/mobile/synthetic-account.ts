import assert from "node:assert/strict";

import { emailMessageSchema } from "@authentication/email-message.contract";
import { registrationSchema } from "@gloups/contracts";
import {
  createAppleHealthClient,
  createCompanionClient,
} from "@gloups/contracts/client";
import { credentials, expect } from "e2e";
import type { App, Screen } from "e2e";

import { companionTabs } from "./companion-tabs";
import { nativeButtons } from "./native-buttons";

export const registerNativeAccount = async (prefix: string) => {
  const adult = credentials.user("adult");

  const input = registrationSchema.parse({
    email: `${prefix}-${adult.username}`,
    name: "Synthetic companion journey",
    password: process.env["E2E_USER_ADULT_PASSWORD"],
  });

  assert.ok(input.email.endsWith("@example.test"));

  const response = await fetch("http://127.0.0.1:4345/api/auth/sign-up/email", {
    body: JSON.stringify(input),
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:4345",
    },
    method: "POST",
  });

  expect(response.status).toBe(200);
  const token = process.env["EMAIL_DELIVERY_TOKEN"];
  assert.ok(token);

  const inbox = await fetch("http://127.0.0.1:4346/messages", {
    headers: { authorization: `Bearer ${token}` },
  });

  const message = emailMessageSchema
    .array()
    .parse(await inbox.json())
    .find(
      (item) => item.recipient === input.email && item.kind === "verification"
    );

  assert.ok(message);
  const verified = await fetch(message.url, { redirect: "manual" });
  expect(verified.status).toBe(302);

  return input.email;
};

const nativeSession = async (email: string) => {
  assert.ok(email.endsWith("@example.test"));

  const response = await fetch("http://127.0.0.1:4345/api/auth/sign-in/email", {
    body: JSON.stringify({
      email,
      password: process.env["E2E_USER_ADULT_PASSWORD"],
    }),
    headers: {
      "content-type": "application/json",
      origin: "http://127.0.0.1:4345",
    },
    method: "POST",
  });

  expect(response.status).toBe(200);

  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  return () => Promise.resolve(cookie);
};

export const nativeCompanion = async (email: string) =>
  createCompanionClient("http://127.0.0.1:4345", await nativeSession(email));

export const nativeAppleHealth = async (email: string) =>
  createAppleHealthClient("http://127.0.0.1:4345", await nativeSession(email));

export const nativeAccount = ({
  app,
  screen,
  platform,
}: {
  app: App;
  screen: Screen;
  platform: string;
}) => {
  const { button, tap } = nativeButtons(screen, platform);
  const accountScreen = screen.getByTestId("account-screen");
  const signedIn = companionTabs(screen, platform)("Today").or(accountScreen);

  const signOut = async () => {
    if (
      !(await button(/^Sign out$/iu).isVisible()) &&
      (await accountScreen.count()) === 0
    ) {
      await screen.scrollUntilVisible(button("Your account"), {
        direction: "up",
      });
      await tap("Your account");
    }

    await screen.scrollUntilVisible(button(/^Sign out$/iu));
    await tap(/^Sign out$/iu);
    await expect(button(/^Sign in$/iu)).toBeVisible();
  };

  return {
    openSignedOut: async () => {
      await app.open();

      if (platform === "ios" && (await button("Open").isVisible())) {
        await tap("Open");
      }

      if (platform === "android" && (await button("Allow").isVisible())) {
        await tap("Allow");
      }

      await expect(
        screen.getByText("Welcome to Gloups").first().or(signedIn)
      ).toBeVisible();

      if (await signedIn.isVisible()) {
        await signOut();
      }
    },
    signOut,
  };
};
