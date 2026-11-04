import {
  accountViewSchema,
  apiErrorSchema,
  appleHealthConnectionViewSchema,
  appleHealthMovementViewSchema,
  appleHealthSleepViewSchema,
  appleHealthStatusViewSchema,
  briefViewSchema,
  companionCommandResultSchema,
  companionDayViewSchema,
  companionSettingsSchema,
  conversationViewSchema,
  dailyContextSchema,
  dailyHistorySchema,
  inferenceContextSchema,
  mealDayViewSchema,
  sharingViewSchema,
} from "@contracts/index";
import type {
  DailyHistory,
  SharingChange,
  ApiError,
  AppleHealthBatch,
  AppleHealthConnectionChange,
  AppleHealthDay,
  BriefRequest,
  CompanionCommand,
  ConversationChange,
  ConversationView,
} from "@contracts/index";

import { createClient } from "../generated/dist/client/index";
import {
  applyCompanionCommand,
  changeAppleHealthConnection,
  changeCompanionConversation,
  changeCompanionSharing,
  generateCompanionBrief,
  getAppleHealthConnection,
  getAppleHealthMovement,
  getAppleHealthSleep,
  getAppleHealthStatus,
  getCompanionCommand,
  getCompanionBrief,
  getCompanionDay,
  getCompanionConversation,
  getCompanionSettings,
  getCompanionSharing,
  getCurrentAccount,
  getDailyContext,
  getDailyHistory,
  getMealDay,
  previewCompanionContext,
  syncAppleHealth,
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
  if (command.kind === "create_meal" || command.kind === "edit_meal") {
    const { nutrition, ...fields } = command;

    return nutrition === undefined ? fields : { ...fields, nutrition };
  }

  if (command.kind !== "create_check_in" && command.kind !== "edit_check_in") {
    return command;
  }

  const { note, ...fields } = command;

  return note === undefined ? fields : { ...fields, note };
};

const readConversation = (view: ConversationView, briefRequestId: string) => {
  if ("briefRequestId" in view && view.briefRequestId !== briefRequestId) {
    throw new Error("Unexpected conversation selection");
  }

  return view;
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
    async brief(selection: AppleHealthDay, signal?: AbortSignal) {
      const result = await getCompanionBrief({
        client,
        headers: { Cookie: await cookie() },
        path: selection,
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return briefViewSchema.parse(result.data);
    },
    async changeConversation(
      briefRequestId: string,
      body: ConversationChange,
      signal?: AbortSignal
    ) {
      const result = await changeCompanionConversation({
        body,
        client,
        headers: { Cookie: await cookie() },
        path: { briefRequestId },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return readConversation(
        conversationViewSchema.parse(result.data),
        briefRequestId
      );
    },
    async changeSharing(body: SharingChange, signal?: AbortSignal) {
      const result = await changeCompanionSharing({
        body,
        client,
        headers: { Cookie: await cookie() },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return sharingViewSchema.parse(result.data);
    },
    async conversation(briefRequestId: string, signal?: AbortSignal) {
      const result = await getCompanionConversation({
        client,
        headers: { Cookie: await cookie() },
        path: { briefRequestId },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return readConversation(
        conversationViewSchema.parse(result.data),
        briefRequestId
      );
    },
    async daily(selection: AppleHealthDay, signal?: AbortSignal) {
      const result = await getDailyContext({
        client,
        headers: { Cookie: await cookie() },
        path: selection,
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      const context = dailyContextSchema.parse(result.data);

      if (
        context.date !== selection.date ||
        context.timeZone !== selection.timeZone
      ) {
        throw new Error("Unexpected daily context selection");
      }

      return context;
    },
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
    async generateBrief(body: BriefRequest, signal?: AbortSignal) {
      const result = await generateCompanionBrief({
        body,
        client,
        headers: { Cookie: await cookie() },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return briefViewSchema.parse(result.data);
    },
    async history(
      selection: Pick<DailyHistory, "date" | "period" | "timeZone">,
      signal?: AbortSignal
    ) {
      const { date, period, timeZone } = selection;

      const result = await getDailyHistory({
        client,
        headers: { Cookie: await cookie() },
        path: { date, period: period === 7 ? "7" : "14", timeZone },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);
      const history = dailyHistorySchema.parse(result.data);

      if (
        history.date !== date ||
        history.timeZone !== timeZone ||
        history.period !== period ||
        (history.state === "ready" && history.days.length !== period)
      ) {
        throw new Error("Unexpected recent-day period");
      }

      return history;
    },
    async meals(date: string, signal?: AbortSignal) {
      const result = await getMealDay({
        client,
        headers: { Cookie: await cookie() },
        path: { date },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return mealDayViewSchema.parse(result.data);
    },
    async previewContext(selection: AppleHealthDay, signal?: AbortSignal) {
      const result = await previewCompanionContext({
        client,
        headers: { Cookie: await cookie() },
        path: selection,
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);
      const context = inferenceContextSchema.parse(result.data);

      if (
        context.date !== selection.date ||
        context.timeZone !== selection.timeZone
      ) {
        throw new Error("Unexpected companion context selection");
      }

      return context;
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
    async sharing(signal?: AbortSignal) {
      const result = await getCompanionSharing({
        client,
        headers: { Cookie: await cookie() },
        signal: signal ?? null,
      });

      checkCompanionError(result.error, result.response);

      return sharingViewSchema.parse(result.data);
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

export const createAppleHealthClient = (
  baseUrl: string,
  cookie: () => Promise<string>,
  options: { fetch?: AccountFetch } = {}
) => {
  const client = createClient({ baseUrl, credentials: "omit" });

  if (options.fetch) {
    client.setConfig({ fetch: options.fetch });
  }

  return {
    async changeConnection(
      body: AppleHealthConnectionChange,
      signal: AbortSignal
    ) {
      const result = await changeAppleHealthConnection({
        body,
        client,
        headers: { Cookie: await cookie() },
        signal,
      });

      checkCompanionError(result.error, result.response);

      return appleHealthConnectionViewSchema.parse(result.data);
    },
    async connection(signal: AbortSignal) {
      const result = await getAppleHealthConnection({
        client,
        headers: { Cookie: await cookie() },
        signal,
      });

      checkCompanionError(result.error, result.response);

      return appleHealthConnectionViewSchema.parse(result.data);
    },
    async movement(day: AppleHealthDay, signal: AbortSignal) {
      const result = await getAppleHealthMovement({
        client,
        headers: { Cookie: await cookie() },
        path: day,
        signal,
      });

      checkCompanionError(result.error, result.response);

      return appleHealthMovementViewSchema.parse(result.data);
    },
    async sleep(timeZone: string, signal: AbortSignal) {
      const result = await getAppleHealthSleep({
        client,
        headers: { Cookie: await cookie() },
        path: { timeZone },
        signal,
      });

      checkCompanionError(result.error, result.response);

      return appleHealthSleepViewSchema.parse(result.data);
    },
    async status(signal: AbortSignal) {
      const result = await getAppleHealthStatus({
        client,
        headers: { Cookie: await cookie() },
        signal,
      });

      checkCompanionError(result.error, result.response);

      return appleHealthStatusViewSchema.parse(result.data);
    },
    async sync(body: AppleHealthBatch, signal: AbortSignal) {
      const result = await syncAppleHealth({
        body,
        client,
        headers: { Cookie: await cookie() },
        signal,
      });

      checkCompanionError(result.error, result.response);

      return appleHealthConnectionViewSchema.parse(result.data);
    },
  };
};
