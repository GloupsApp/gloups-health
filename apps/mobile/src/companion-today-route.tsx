import { useState } from "react";

import { useAccount } from "./account-context";
import { AccountStatusScreen } from "./auth-route-screen";
import { CompanionScreenFrame } from "./companion-screen-frame";
import { localDay } from "./day-selection";
import { TodayScreen } from "./today-screen";

export const CompanionTodayRoute = () => {
  const { refresh, state } = useAccount();
  const [selection, setSelection] = useState(localDay);

  if (state.status !== "authenticated") {
    return <AccountStatusScreen />;
  }

  return (
    <CompanionScreenFrame testID="today-heading" title="Today" withinTabs>
      <TodayScreen
        accountId={state.data.account.id}
        onAuthenticationRequired={refresh}
        onSelect={setSelection}
        selection={selection}
      />
    </CompanionScreenFrame>
  );
};
