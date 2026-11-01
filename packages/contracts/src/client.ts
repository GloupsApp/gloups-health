import { accountViewSchema, apiErrorSchema } from "@contracts/index";

import { createClient } from "../generated/dist/client/index";
import { getCurrentAccount } from "../generated/dist/sdk.gen";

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
