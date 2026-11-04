import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { createCheckInStore } from "./check-in-store";
import { companionClient } from "./companion-client";
import type { DaySelection } from "./day-selection";

const currentInstant = () => new Date();

export const useCheckIn = (
  selection: DaySelection,
  onAuthenticationRequired: () => void,
  onChanged: () => void
) => {
  const store = useMemo(
    () =>
      createCheckInStore({
        client: companionClient,
        newRequestId: randomUUID,
        now: currentInstant,
        onAuthenticationRequired,
        onChanged,
        selection,
      }),
    [onAuthenticationRequired, onChanged, selection]
  );

  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useFocusEffect(
    useCallback(() => {
      void store.start();

      const subscription = AppState.addEventListener("change", (next) => {
        if (next === "active") {
          void store.start();
        } else {
          store.retire();
        }
      });

      return () => {
        subscription.remove();
        store.retire();
      };
    }, [store])
  );

  return { ...store, state };
};
