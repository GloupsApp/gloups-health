import {
  accountViewSchema,
  apiErrorSchema,
  companionCommandResultSchema,
  companionDayViewSchema,
  companionSettingsSchema,
} from "@contracts/index";
import type { ApiError, CompanionCommand } from "@contracts/index";

import { createClient } from "../generated/dist/client/index";
import {
  applyCompanionCommand,
  getCompanionCommand,
  getCompanionDay,
  getCompanionSettings,
  getCurrentAccount,
} from "../generated/dist/sdk.gen";

export type AccountFetch = (
  ...args: Parameters<typeof fetch>
) => ReturnType<typeof fetch>;

export class AccountApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId: string | undefined;
  constructor(code: string, status: number, requestId?: string) {
    super(code);
    this.name = "AccountApiError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

/** Cookies come from Better Auth's Expo client, never the platform cookie jar. */
export const createAccountClient = (
  baseUrl: string,
  cookie: () => Promise<string>,
  options: { fetch?: AccountFetch } = {}
) => {
  const client = createClient({ baseUrl, credentials: "omit" });

  if (options.fetch) {
    client.setConfig({ fetch: options.fetch });
  }

  return {
    async current(signal?: AbortSignal) {
      const result = await getCurrentAccount({
        client,
        headers: { Cookie: await cookie() },
        signal: signal ?? null,
      });

      if (result.error !== undefined) {
        const error = apiErrorSchema.parse(result.error);
        throw new AccountApiError(
          error.error.code,
          result.response?.status ?? 503,
          error.error.requestId
        );
      }

      // Generated clients may skip response validators for empty/204 bodies.
      // The owned boundary must validate every successful result as well.
      return accountViewSchema.parse(result.data);
    },
  };
};

const checkCompanionError = (
  error: ApiError | undefined,
  response: Response | undefined
) => {
  if (error !== undefined) {
    const parsed = apiErrorSchema.parse(error);
    throw new AccountApiError(
      parsed.error.code,
      response?.status ?? 503,
      parsed.error.requestId
    );
  }
};

const companionBody = (command: CompanionCommand) => {
  if (command.kind === "settings" || command.kind === "delete_check_in") {
    return command;
  }

  const { note, ...fields } = command;

  return note === undefined ? fields : { ...fields, note };
};

export const createCompanionClient = (
  baseUrl: string,
  cookie: () => Promise<string>,
  options: { fetch?: AccountFetch } = {}
) => {
  const client = createClient({ baseUrl, credentials: "omit" });

  if (options.fetch) {
    client.setConfig({ fetch: options.fetch });
  }

  return {
    async day(date: string, signal?: AbortSignal) {
      const result = await getCompanionDay({
        client,
        headers: { Cookie: await cookie() },
        path: { date },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return companionDayViewSchema.parse(result.data);
    },
    async result(requestId: string, signal?: AbortSignal) {
      const result = await getCompanionCommand({
        client,
        headers: { Cookie: await cookie() },
        path: { commandId: requestId },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return companionCommandResultSchema.parse(result.data);
    },
    async settings(signal?: AbortSignal) {
      const result = await getCompanionSettings({
        client,
        headers: { Cookie: await cookie() },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return companionSettingsSchema.parse(result.data);
    },
    async submit(command: CompanionCommand, signal?: AbortSignal) {
      const result = await applyCompanionCommand({
        body: companionBody(command),
        client,
        headers: { Cookie: await cookie() },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return companionCommandResultSchema.parse(result.data);
    },
  };
};

export type CompanionClient = ReturnType<typeof createCompanionClient>;
