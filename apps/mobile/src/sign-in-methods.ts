import { Platform } from "react-native";
import { z } from "zod";

import { errorMessage } from "./auth-actions";
import { authClient } from "./auth-client";
import { telemetry } from "./telemetry";

export const providerSchema = z.enum(["apple", "google"]);

const methodSchema = z.object({
  available: z.boolean(),
  id: z.string(),
  providerId: z.string(),
});

export type SignInMethod = z.infer<typeof methodSchema>;

export const loadProviders = async () => {
  const response = await authClient.$fetch<unknown>("/providers");

  if (response.error) {
    telemetry("journey", "providers_load", "error");
    throw new Error(errorMessage(response.error));
  }

  const providers = providerSchema.array().parse(response.data);
  telemetry("journey", "providers_load", "success");

  return providers.filter(
    (provider) => provider !== "apple" || Platform.OS === "ios"
  );
};

export const loadMethods = async () => {
  const response = await authClient.$fetch<unknown>("/methods");

  if (response.error) {
    telemetry("journey", "methods_load", "error");
    throw new Error(errorMessage(response.error));
  }

  const methods = methodSchema.array().parse(response.data);
  telemetry("journey", "methods_load", "success");

  return methods;
};

export const changeMethod = async (
  path: "/methods/password" | "/methods/unlink",
  body: Record<string, string>
) => {
  const response = await authClient.$fetch(path, { body, method: "POST" });

  if (response.error) {
    telemetry(
      "journey",
      path === "/methods/password" ? "methods_password" : "methods_unlink",
      "error"
    );
    throw new Error(errorMessage(response.error));
  }

  telemetry(
    "journey",
    path === "/methods/password" ? "methods_password" : "methods_unlink",
    "success"
  );
};
