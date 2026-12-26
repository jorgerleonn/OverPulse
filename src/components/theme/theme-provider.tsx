"use client";

import * as React from "react";
import { Toaster } from "sonner";
import {
  ACCENT_COOKIE,
  DEFAULT_ACCENT,
  DEFAULT_THEME,
  THEME_COOKIE,
  getAccentOption,
  getChartTokens,
  type AccentId,
  type AccentOption,
  type ThemeMode,
} from "@/lib/theme";

interface ThemeContextValue {
  theme: ThemeMode;
  accent: AccentId;
  accentOption: AccentOption;
  setTheme: (theme: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

function persistPreference(name: string, value: string): void {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function ThemeProvider({
  initialTheme = DEFAULT_THEME,
  initialAccent = DEFAULT_ACCENT,
  children,
}: {
  initialTheme?: ThemeMode;
  initialAccent?: AccentId;
  children: React.ReactNode;
}) {
  const [theme, setThemeState] = React.useState<ThemeMode>(initialTheme);
  const [accent, setAccentState] = React.useState<AccentId>(initialAccent);

  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = accent;
    root.style.colorScheme = theme;
    persistPreference(THEME_COOKIE, theme);
    persistPreference(ACCENT_COOKIE, accent);
  }, [theme, accent]);

  const value = React.useMemo<ThemeContextValue>(
    () => ({
      theme,
      accent,
      accentOption: getAccentOption(accent),
      setTheme: setThemeState,
      setAccent: setAccentState,
      toggleTheme: () => setThemeState((previous) => (previous === "dark" ? "light" : "dark")),
    }),
    [theme, accent],
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
      <Toaster
        theme={theme}
        position="top-right"
        richColors
        closeButton
        toastOptions={{
          style: {
            background: "var(--bg-card)",
            border: "1px solid var(--border)",
            color: "var(--text-main)",
          },
        }}
      />
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme debe usarse dentro de ThemeProvider");
  }
  return context;
}

/** Tokens resueltos para gráficas ECharts a partir del tema y acento activos. */
export function useChartTokens() {
  const { theme, accent } = useTheme();
  return React.useMemo(() => getChartTokens(theme, accent), [theme, accent]);
}
