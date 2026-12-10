import { useEffect, useState } from "react";

export const THEME_KEY = "neoinbox.theme";

export const THEME_OPTIONS = ["light", "dark", "auto"] as const;
export type ThemePreference = (typeof THEME_OPTIONS)[number];
export type ResolvedTheme = "light" | "dark";

export const DEFAULT_THEME: ThemePreference = "light";

const isValidTheme = (value: string): value is ThemePreference =>
  (THEME_OPTIONS as readonly string[]).includes(value);

const listeners = new Set<() => void>();
let mediaBound = false;

const notify = (): void => {
  for (const listener of listeners) listener();
};

const systemPrefersDark = (): boolean => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
};

export const getThemePreference = (): ThemePreference => {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === null) return DEFAULT_THEME;
    return isValidTheme(raw) ? raw : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
};

export const resolveTheme = (pref: ThemePreference = getThemePreference()): ResolvedTheme => {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return systemPrefersDark() ? "dark" : "light";
};

export const applyTheme = (pref: ThemePreference = getThemePreference()): ResolvedTheme => {
  const resolved = resolveTheme(pref);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
  }
  return resolved;
};

export const setThemePreference = (pref: ThemePreference): void => {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Storage unavailable; still apply in-memory for this session.
  }
  applyTheme(pref);
  notify();
};

const bindSystemListener = (): void => {
  if (mediaBound || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  mediaBound = true;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = (): void => {
    if (getThemePreference() === "auto") {
      applyTheme("auto");
      notify();
    }
  };
  mq.addEventListener("change", onChange);
};

export const initTheme = (): ResolvedTheme => {
  bindSystemListener();
  return applyTheme();
};

export const subscribeTheme = (listener: () => void): (() => void) => {
  bindSystemListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useResolvedTheme = (): ResolvedTheme => {
  const [theme, setTheme] = useState<ResolvedTheme>(() => resolveTheme());
  useEffect(() => {
    setTheme(resolveTheme());
    return subscribeTheme(() => setTheme(resolveTheme()));
  }, []);
  return theme;
};
