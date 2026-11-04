import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useAccount } from "./account-context";
import { AccountStatusScreen } from "./auth-route-screen";
import {
  CompanionHeaderAction,
  CompanionScreenFrame,
} from "./companion-screen-frame";
import { DailyHistoryScreen } from "./daily-history-screen";
import type { HistoryPeriod } from "./daily-history-screen";
import { localDay, sameDay } from "./day-selection";
import type { DaySelection } from "./day-selection";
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

  const [historyThrough, setHistoryThrough] = useState<DaySelection | null>(
    null
  );

  const [period, setPeriod] = useState<HistoryPeriod>(7);

  const health = useMemo(
    () => createTodayAppleHealthStore(accountId, onAuthenticationRequired),
    [accountId, onAuthenticationRequired]
  );

  const { date, timeZone } = selection;
  const state = useSyncExternalStore(health.subscribe, health.getSnapshot);

  useFocusEffect(
    useCallback(() => {
      if (historyThrough !== null) {
        return;
      }

      void health.start({ date, timeZone });

      return health.retire;
    }, [date, health, historyThrough, timeZone])
  );

  const selectDay = (next: DaySelection) => {
    if (!sameDay(next, selection)) {
      health.retire();
      setSelection(next);
    }
  };

  if (historyThrough !== null) {
    const closeHistory = () => setHistoryThrough(null);

    return (
      <CompanionScreenFrame
        key="history"
        leading={
          <CompanionHeaderAction
            icon="back"
            label="Back to daily view"
            onPress={closeHistory}
          />
        }
        testID="history-heading"
        title="Recent days"
        withinTabs
      >
        <DailyHistoryScreen
          accountId={accountId}
          onAuthenticationRequired={onAuthenticationRequired}
          onPeriod={setPeriod}
          onSelect={(next) => {
            selectDay(next);
            closeHistory();
          }}
          period={period}
          through={historyThrough}
        />
      </CompanionScreenFrame>
    );
  }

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
    <CompanionScreenFrame
      key="day"
      testID="today-heading"
      title="Today"
      withinTabs
    >
      <TodayScreen
        accountId={accountId}
        appleHealth={{
          movement: card("movement", daily),
          sleep: card("sleep", sleep),
          workouts: card("workouts", daily),
        }}
        onAuthenticationRequired={onAuthenticationRequired}
        onBrowseHistory={() =>
          setHistoryThrough(localDay(new Date(), timeZone))
        }
        onSelect={selectDay}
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
