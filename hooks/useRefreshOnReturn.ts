import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";

/** Runs `refresh` when the screen opens or gets focus, and when the app comes back to it. */
export function useRefreshOnReturn(refresh: () => void) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useFocusEffect(useCallback(() => {
    latest.current();
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") latest.current(); });
    return () => subscription.remove();
  }, []));
}
