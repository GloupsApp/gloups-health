import { createContext, use } from "react";
import type { PropsWithChildren } from "react";

import { useAccountStore } from "./use-account";

const AccountContext = createContext<ReturnType<typeof useAccountStore> | null>(
  null
);

export const AccountProvider = ({ children }: PropsWithChildren) => {
  const account = useAccountStore();

  return <AccountContext value={account}>{children}</AccountContext>;
};

export const useAccount = () => {
  const account = use(AccountContext);

  if (account === null) {
    throw new Error("AccountProvider is required");
  }

  return account;
};
