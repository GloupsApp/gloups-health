import type { AppleHealthStatusView } from "@gloups/shared/contracts";

export const appleHealthFreshnessMessage = (
  { lastImportedAt }: Extract<AppleHealthStatusView, { state: "available" }>,
  now: number
) => {
  if (lastImportedAt === null) {
    return "Connected. No confirmed import time is available.";
  }

  return now - Date.parse(lastImportedAt) > 24 * 60 * 60 * 1000
    ? "Last import was over a day ago."
    : "Records were imported within the last day.";
};
