import type { DatabaseTransaction } from "@database/public";
import { gloupsAccount } from "@database/schema";
import { eq } from "drizzle-orm";

export const lockAccountOwner = async (
  transaction: DatabaseTransaction,
  accountId: string
): Promise<boolean> => {
  const [account] = await transaction
    .select({ id: gloupsAccount.id })
    .from(gloupsAccount)
    .where(eq(gloupsAccount.id, accountId))
    .for("update");

  return account !== undefined;
};
