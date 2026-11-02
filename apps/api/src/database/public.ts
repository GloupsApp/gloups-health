import {
  account,
  gloupsAccount,
  providerRevocation,
  rateLimit,
  session,
  user,
  verification,
} from "@database/schema";

export { createDatabase, IDENTITY_DATABASE } from "@database/database";

export type { Database } from "@database/database";

export { gloupsAccount } from "@database/schema";

export {
  companionSettings,
  companionPurposeDecision,
  companionCommandReceipt,
  companionDay,
} from "@database/schema";

export const authSchema = {
  account,
  gloupsAccount,
  providerRevocation,
  rateLimit,
  session,
  user,
  verification,
};
