import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { companionClient } from "./companion-client";
import { createCompanionSettingsStore } from "./companion-settings-store";

export const useCompanionSettings = (onAuthenticationRequired: () => void) => {
  const store = useMemo(
    () =>
      createCompanionSettingsStore({
        client: companionClient,
        newRequestId: randomUUID,
        onAuthenticationRequired,
      }),
    [onAuthenticationRequired]
  );

  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useFocusEffect(
    useCallback(() => {
      void store.start();
    }, [store])
  );

  useEffect(() => store.retire, [store]);

  return { ...store, state };
};
