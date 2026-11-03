import { createContext, use, useMemo, useState } from "react";
import type { PropsWithChildren } from "react";

const CompanionSessionContext = createContext<{
  methodMessage: string;
  setMethodMessage: (message: string) => void;
} | null>(null);

export const CompanionSessionProvider = ({ children }: PropsWithChildren) => {
  const [methodMessage, setMethodMessage] = useState("");

  const session = useMemo(
    () => ({ methodMessage, setMethodMessage }),
    [methodMessage]
  );

  return (
    <CompanionSessionContext value={session}>
      {children}
    </CompanionSessionContext>
  );
};

export const useCompanionSession = () => {
  const session = use(CompanionSessionContext);

  if (session === null) {
    throw new Error("CompanionSessionProvider is required");
  }

  return session;
};
