import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

/**
 * The time a screen draws with. It is read when the screen opens, each time it
 * comes back into view, and whenever the app returns to the front, never in the
 * middle of a render.
 */
export const useNow = (): Date => {
  const [now, setNow] = useState(() => new Date());

  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
    }, [])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setNow(new Date());
      }
    });

    return () => subscription.remove();
  }, []);

  return now;
};
