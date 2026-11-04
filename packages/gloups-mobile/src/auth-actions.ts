import {
  authErrorSchema,
  passwordPolicy,
  passwordSchema,
  registrationSchema,
} from "@gloups/shared/contracts";
import { telemetryNow } from "@gloups/shared/observability/mobile";

import {
  authClient,
  completeProviderAuth,
  SessionRetiredError,
} from "./auth-client";
import type { SocialProvider } from "./auth-client";
import { telemetry, telemetryOutcome } from "./telemetry";

export type AuthMode = "sign-in" | "sign-up" | "verify" | "recover" | "reset";

interface AuthInput {
  mode: AuthMode;
  email: string;
  password: string;
  name: string;
  resetToken: string | null;
}

export const errorMessage = (error: {
  code?: string | undefined;
  message?: string | undefined;
}) => {
  const result = authErrorSchema.safeParse({ message: "", ...error });

  if (!result.success) {
    return "We could not reach Gloups. Please try again.";
  }

  switch (result.data.code) {
    case "PROVIDER_CANCELLED":
    case "ACCESS_DENIED": {
      return "Sign-in was cancelled. Try again or use another linked method.";
    }

    case "ACCOUNT_NOT_LINKED": {
      return "Sign in with your existing method, then link this provider from your account.";
    }

    case "SOCIAL_ACCOUNT_ALREADY_LINKED":
    case "ACCOUNT_ALREADY_LINKED_TO_DIFFERENT_USER": {
      return "This provider belongs to another Gloups account. Use a different provider account.";
    }

    case "FAILED_TO_UNLINK_LAST_ACCOUNT": {
      return "Add another available sign-in method before removing this one.";
    }

    case "FRESH_SESSION_REQUIRED":
    case "LINK_SESSION_EXPIRED":
    case "SESSION_NOT_FRESH": {
      return "Sign out and sign in again before changing your sign-in methods.";
    }

    case "PROVIDER_ACCESS_REVOKED": {
      return "Recover access with Apple or Google, or sign in with another linked method.";
    }

    case "PROVIDER_NOT_FOUND": {
      return "This provider is unavailable. Use another method or try again later.";
    }

    case "INVALID_EMAIL_OR_PASSWORD": {
      return "The email or password is incorrect.";
    }

    case "EMAIL_NOT_VERIFIED": {
      return "Verify your email before signing in.";
    }

    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL": {
      return "An account may already use this email. Try signing in or resetting your password.";
    }

    case "TOO_MANY_REQUESTS": {
      return "Please wait a moment before trying again.";
    }

    case "INVALID_TOKEN":
    case "TOKEN_EXPIRED": {
      return "This link is invalid or has expired. Request a new one.";
    }

    default: {
      return "We could not complete that request. Please try again.";
    }
  }
};

const result = (
  mode: AuthMode,
  message = "",
  signedIn = false,
  clearPassword = true
) => ({ clearPassword, message, mode, signedIn });

export const performAuthAction = async (input: AuthInput) => {
  const { mode, password, name, resetToken } = input;
  const email = input.email.trim();
  const started = telemetryNow();

  const operation = {
    recover: "auth_recover",
    reset: "auth_reset_password",
    "sign-in": "auth_sign_in",
    "sign-up": "auth_sign_up",
    verify: "auth_verify_email",
  } as const;

  const record = (error: { code?: string | undefined } | null | undefined) => {
    telemetry(
      "journey",
      operation[mode],
      error ? telemetryOutcome(error.code) : "success",
      telemetryNow() - started
    );
  };

  try {
    if (mode === "sign-up") {
      const parsed = registrationSchema.safeParse({ email, name, password });

      if (!parsed.success) {
        telemetry("journey", operation[mode], "invalid_input");

        return result(
          mode,
          `Enter a valid email and a password of ${passwordPolicy.minimumLength} to ${passwordPolicy.maximumLength} characters. Your name can be up to 100 characters.`,
          false,
          false
        );
      }

      const response = await authClient.signUp.email({
        ...parsed.data,
        callbackURL: "gloups-health://verified",
      });

      record(response.error);

      return response.error
        ? result(mode, errorMessage(response.error))
        : result("verify");
    }

    if (mode === "sign-in") {
      const response = await authClient.signIn.email({ email, password });
      record(response.error);

      if (response.error) {
        return result(
          response.error.code === "EMAIL_NOT_VERIFIED" ? "verify" : mode,
          errorMessage(response.error)
        );
      }

      return result(mode, "", true);
    }

    if (mode === "verify") {
      const response = await authClient.sendVerificationEmail({
        callbackURL: "gloups-health://verified",
        email,
      });

      record(response.error);

      return result(
        mode,
        response.error
          ? errorMessage(response.error)
          : "If verification is needed, a new link is on its way."
      );
    }

    if (mode === "recover") {
      const response = await authClient.requestPasswordReset({
        email,
        redirectTo: "gloups-health://reset-password",
      });

      record(response.error);

      return result(
        mode,
        response.error
          ? errorMessage(response.error)
          : "If this email has a password, a reset link is on its way."
      );
    }

    if (!resetToken || !passwordSchema.safeParse(password).success) {
      telemetry("journey", operation[mode], "invalid_input");

      return result(
        mode,
        `Use a valid reset link and a password of ${passwordPolicy.minimumLength} to ${passwordPolicy.maximumLength} characters.`,
        false,
        false
      );
    }

    const response = await authClient.resetPassword({
      newPassword: password,
      token: resetToken,
    });

    record(response.error);

    return response.error
      ? result(mode, errorMessage(response.error))
      : result(
          "sign-in",
          "Your password was reset. Sign in with your new password."
        );
  } catch (error) {
    telemetry(
      "journey",
      operation[mode],
      telemetryOutcome(
        error instanceof SessionRetiredError ? error.code : undefined
      ),
      telemetryNow() - started
    );

    return result(
      mode,
      "We could not reach Gloups. Please try again.",
      false,
      false
    );
  }
};

export const performSocialAction = async (
  provider: SocialProvider,
  linking = false
) => {
  const started = telemetryNow();

  try {
    const outcome = await completeProviderAuth(provider, linking);
    telemetry(
      "journey",
      linking ? "provider_link" : "provider_sign_in",
      outcome.completed ? "success" : telemetryOutcome(outcome.error?.code),
      telemetryNow() - started
    );

    return {
      completed: outcome.completed,
      message: outcome.error ? errorMessage(outcome.error) : "",
    };
  } catch (error) {
    telemetry(
      "journey",
      linking ? "provider_link" : "provider_sign_in",
      telemetryOutcome(
        error instanceof SessionRetiredError ? error.code : undefined
      ),
      telemetryNow() - started
    );

    return {
      completed: false,
      message:
        "We could not reach the provider. Try again or use another linked method.",
    };
  }
};
