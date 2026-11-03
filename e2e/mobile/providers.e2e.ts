import { test } from "@e2e-dev/mobile";
import { expect } from "e2e";

import { nativeButtons } from "./native-buttons";
import { nativeAccount } from "./synthetic-account";

test(
  "provider cancellation, explicit linking, last-method protection, removal and recovery failure",
  {
    skip: process.env["GLOUPS_PROVIDER_FIXTURE"] !== "1",
    timeout: 240_000,
  },
  async ({ app, device, platform, screen }) => {
    const { button, tap } = nativeButtons(screen, platform);
    const account = nativeAccount({ app, platform, screen });
    const googleSignIn = /^Continue with Google$/iu;

    const input = (name: string) =>
      platform === "ios"
        ? screen.getByRole("textbox", name).first()
        : screen.getByRole("textbox", name);

    await account.openSignedOut();

    const openProvider = async (label: RegExp, action: string) => {
      await screen.scrollUntilVisible(button(label), {
        direction: "up",
      });
      await tap(label);

      if (platform === "ios") {
        await expect(
          screen.getByRole("button", "Continue").or(button(action))
        ).toBeVisible();

        if (await button("Continue").isVisible()) {
          await tap("Continue");
        }
      } else {
        await expect(
          button("Stay signed out").or(button(action))
        ).toBeVisible();

        if (await button("Stay signed out").isVisible()) {
          await tap("Stay signed out");
        }
      }

      await expect(button(action)).toBeVisible();
      await tap(action);

      if (platform === "ios") {
        await device.openApp("app.gloups.health", { relaunch: false });
      }
    };

    await openProvider(googleSignIn, "Cancel provider");
    await expect(
      screen.getByText(
        "Sign-in was cancelled. Try again or use another linked method."
      )
    ).toBeVisible();
    await openProvider(/^Continue with Apple$/iu, "Use synthetic Apple");
    await expect(screen.getByTestId("today-heading")).toBeVisible();
    await screen.scrollUntilVisible(button("Your account"), {
      direction: "up",
    });
    await tap("Your account");
    const email = await screen.getByTestId("account-email").textContent();
    await tap("Remove Apple");
    await screen.scrollUntilVisible(button("Confirm removal"));
    await tap("Confirm removal");
    await screen.scrollUntilVisible(
      screen.getByText(
        "Add another available sign-in method before removing this one."
      )
    );
    await expect(
      screen.getByText(
        "Add another available sign-in method before removing this one."
      )
    ).toBeVisible();
    await screen.scrollUntilVisible(button("Keep method"), {
      direction: "up",
    });
    await tap("Keep method");
    await openProvider(/^Link Google$/iu, "Use synthetic Google");
    await screen.scrollUntilVisible(button("Remove Google"), {
      direction: "up",
    });
    await expect(button("Remove Google")).toBeVisible();
    await app.restart();
    await expect(screen.getByTestId("today-heading")).toBeVisible();
    await screen.scrollUntilVisible(button("Your account"), {
      direction: "up",
    });
    await tap("Your account");
    await tap("Remove Apple");
    await screen.scrollUntilVisible(button("Confirm removal"));
    await tap("Confirm removal");
    await expect(button(googleSignIn)).toBeVisible();
    await openProvider(googleSignIn, "Use synthetic Google");
    await expect(screen.getByTestId("today-heading")).toBeVisible();
    await screen.scrollUntilVisible(button("Your account"), {
      direction: "up",
    });
    await tap("Your account");
    await expect(screen.getByTestId("account-email")).toHaveText(email ?? "");
    await account.signOut();
    await tap("Forgot password?");
    await input("Email").fill(email ?? "");
    await (platform === "ios"
      ? input("Email").press("Enter")
      : device.dismissKeyboard());
    await tap("Send reset link");
    await expect(
      screen.getByText(
        "If this email has a password, a reset link is on its way."
      )
    ).toBeVisible();
    await device.openLink("gloups-health://reset-password?error=INVALID_TOKEN");

    if (platform === "ios") {
      await expect(
        button("Open").or(
          screen.getByText("This reset link has expired. Request a new link.")
        )
      ).toBeVisible();
    }

    if (platform === "ios" && (await button("Open").isVisible())) {
      await tap("Open");
    }

    await expect(
      screen.getByText("This reset link has expired. Request a new link.")
    ).toBeVisible();
  }
);
