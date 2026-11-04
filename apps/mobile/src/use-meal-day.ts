import type { CompanionCommand, MealDayView } from "@gloups/contracts";
import {
  AccountApiError,
  createCompanionClient,
} from "@gloups/contracts/client";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";

import {
  apiUrl,
  captureAccountSession,
  SessionRetiredError,
} from "./auth-client";
import { observedFetch } from "./telemetry";

type MealCommand = Extract<CompanionCommand, { kind: `${string}_meal` }>;

const mealSession = async (accountId: string, signal: AbortSignal) => {
  const assertCurrent = await captureAccountSession(accountId, signal);

  const client = createCompanionClient(apiUrl, assertCurrent, {
    fetch: observedFetch,
  });

  return { assertCurrent, client };
};

const readMealDay = async (
  accountId: string,
  date: string,
  signal: AbortSignal
) => {
  const { assertCurrent, client } = await mealSession(accountId, signal);
  const next = await client.meals(date, signal);
  await assertCurrent();

  if (next.mealDay.date !== date) {
    throw new Error("Unexpected meal diary date");
  }

  return next;
};

const submitMeal = async (
  accountId: string,
  date: string,
  command: MealCommand,
  signal: AbortSignal
) => {
  const { assertCurrent, client } = await mealSession(accountId, signal);
  const result = await client.submit(command, signal);
  await assertCurrent();

  if (!("mealDay" in result) || result.mealDay.date !== date) {
    throw new Error("Meal command response is missing its diary");
  }

  return { mealDay: result.mealDay, settings: result.settings };
};

const authenticationRequired = (failure: Error) =>
  failure instanceof SessionRetiredError ||
  (failure instanceof AccountApiError &&
    (failure.code === "AUTH_REQUIRED" || failure.code === "EMAIL_UNVERIFIED"));

export const useMealDay = (
  accountId: string,
  date: string,
  onAuthenticationRequired: () => void
) => {
  const lifetime = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const readVersion = useRef(0);
  const [view, setView] = useState<MealDayView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<MealCommand | null>(null);

  const load = useCallback(
    async (signal: AbortSignal) => {
      readVersion.current += 1;
      const version = readVersion.current;
      setLoadFailed(false);

      try {
        const next = await readMealDay(accountId, date, signal);

        if (!signal.aborted && version === readVersion.current) {
          setView(next);
        }
      } catch (error_) {
        if (signal.aborted || version !== readVersion.current) {
          return;
        }

        setView(null);
        setLoadFailed(true);

        if (error_ instanceof Error && authenticationRequired(error_)) {
          onAuthenticationRequired();
        }
      }
    },
    [accountId, date, onAuthenticationRequired]
  );

  useFocusEffect(
    useCallback(() => {
      const retire = () => {
        lifetime.current?.abort();
        lifetime.current = null;
        inFlight.current = false;
      };

      const start = () => {
        retire();
        const controller = new AbortController();
        lifetime.current = controller;
        setBusy(false);
        setView(null);
        void load(controller.signal);
      };

      if (AppState.currentState === "active") {
        start();
      }

      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          start();
        } else {
          retire();
        }
      });

      return () => {
        subscription.remove();
        retire();
      };
    }, [load])
  );

  const retryLoad = () => {
    if (lifetime.current !== null && !inFlight.current) {
      void load(lifetime.current.signal);
    }
  };

  const submit = async (command: MealCommand) => {
    const signal = lifetime.current?.signal;

    if (!signal || inFlight.current) {
      return false;
    }

    readVersion.current += 1;
    inFlight.current = true;
    setPending(command);
    setBusy(true);
    setError(null);

    let saved = false;

    try {
      const next = await submitMeal(accountId, date, command, signal);

      if (!signal.aborted) {
        setView(next);
        setPending(null);
        saved = true;
      }
    } catch (error_) {
      if (signal.aborted) {
        return false;
      }

      if (error_ instanceof Error && authenticationRequired(error_)) {
        setView(null);
        onAuthenticationRequired();
      } else if (
        error_ instanceof AccountApiError &&
        [400, 403, 404, 409].includes(error_.status)
      ) {
        setPending(null);
        setView(null);
        setError(
          "The meal couldn't be changed. Check the latest diary and try again."
        );
        await load(signal);
      } else {
        setError("Couldn't confirm the change. Retry when you're connected.");
      }
    }

    if (!signal.aborted) {
      inFlight.current = false;
      setBusy(false);
    }

    return saved;
  };

  const clearError = () => {
    setError(null);
    setPending(null);

    if (pending !== null) {
      setView(null);
      retryLoad();
    }
  };

  return {
    busy,
    clearError,
    error,
    loadFailed,
    pending,
    retryLoad,
    submit,
    view,
  };
};
