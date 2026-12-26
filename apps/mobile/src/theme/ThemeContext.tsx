import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useColorScheme } from "react-native";
import * as SecureStore from "expo-secure-store";
import { DESIGN_TOKENS } from "@agnesflora/constants";
import type { ThemePreference } from "@agnesflora/shared-types";

const THEME_STORAGE_KEY = "agnesflora_theme_preference";

type ColorPalette = typeof DESIGN_TOKENS.light | typeof DESIGN_TOKENS.dark;

interface ThemeContextValue {
  scheme: "light" | "dark";
  preference: ThemePreference;
  colors: ColorPalette;
  setPreference: (pref: ThemePreference) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  scheme: "light",
  preference: "system",
  colors: DESIGN_TOKENS.light,
  setPreference: async () => undefined,
  toggleTheme: async () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>("system");

  useEffect(() => {
    SecureStore.getItemAsync(THEME_STORAGE_KEY)
      .then((stored) => {
        if (stored === "light" || stored === "dark" || stored === "system") {
          setPreferenceState(stored);
        }
      })
      .catch(() => undefined);
  }, []);

  const scheme: "light" | "dark" =
    preference === "system" ? (systemScheme === "dark" ? "dark" : "light") : preference;

  const setPreference = useCallback(async (pref: ThemePreference) => {
    setPreferenceState(pref);
    await SecureStore.setItemAsync(THEME_STORAGE_KEY, pref).catch(() => undefined);
  }, []);

  const toggleTheme = useCallback(async () => {
    await setPreference(scheme === "dark" ? "light" : "dark");
  }, [scheme, setPreference]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      scheme,
      preference,
      colors: scheme === "dark" ? DESIGN_TOKENS.dark : DESIGN_TOKENS.light,
      setPreference,
      toggleTheme,
    }),
    [scheme, preference, setPreference, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
