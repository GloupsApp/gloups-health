import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useAccount } from "./account-context";
import { AccountStatusScreen } from "./auth-route-screen";
import { CompanionScreenFrame } from "./companion-screen-frame";
import { localDay, sameDay } from "./day-selection";
import { createTodayAppleHealthStore } from "./today-apple-health-store";
import { TodayScreen } from "./today-screen";

const Today = ({
  accountId,
  onAuthenticationRequired,
}: {
  accountId: string;
  onAuthenticationRequired: () => void;
}) => {
  const [selection, setSelection] = useState(localDay);

  const health = useMemo(
    () => createTodayAppleHealthStore(accountId, onAuthenticationRequired),
    [accountId, onAuthenticationRequired]
  );

  const { date, timeZone } = selection;
  const state = useSyncExternalStore(health.subscribe, health.getSnapshot);

  useFocusEffect(
    useCallback(() => {
      void health.start({ date, timeZone });

      return health.retire;
    }, [date, health, timeZone])
  );

  const sleep = state.sleep?.timeZone === timeZone ? state.sleep.view : null;

  const daily =
    state.daily !== null && sameDay(state.daily.selection, selection)
      ? state.daily.view
      : null;

  const card = <View,>(
    name: Parameters<typeof health.act>[0],
    view: View | null
  ) => ({
    busy: state.pending !== null,
    connectionNotice: state.connectionNotice,
    failed:
      state.failed.includes(name) ||
      (name === "sleep" ? state.failedViews.sleep : state.failedViews.daily),
    importing:
      state.pending?.kind === "card" &&
      state.pending.card === name &&
      state.pending.action === "import",
    onAction: (action: Parameters<typeof health.act>[1]) => {
      void health.act(name, action);
    },
    view,
  });

  return (
    <CompanionScreenFrame testID="today-heading" title="Today" withinTabs>
      <TodayScreen
        accountId={accountId}
        appleHealth={{
          movement: card("movement", daily),
          sleep: card("sleep", sleep),
          workouts: card("workouts", daily),
        }}
        onAuthenticationRequired={onAuthenticationRequired}
        onSelect={(next) => {
          if (!sameDay(next, selection)) {
            health.retire();
            setSelection(next);
          }
        }}
        selection={selection}
      />
    </CompanionScreenFrame>
  );
};

export const CompanionTodayRoute = () => {
  const { refresh, state } = useAccount();

  if (state.status !== "authenticated") {
    return <AccountStatusScreen />;
  }

  return (
    <Today
      accountId={state.data.account.id}
      key={state.data.account.id}
      onAuthenticationRequired={refresh}
    />
  );
};
