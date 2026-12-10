import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  DEFAULT_THEME,
  getThemePreference,
  initTheme,
  resolveTheme,
  setThemePreference,
  THEME_KEY,
} from "./themePrefs";

const mockMatchMedia = (matches: boolean) => {
  const listeners = new Set<() => void>();
  const mq = {
    matches,
    media: "(prefers-color-scheme: dark)",
    addEventListener: vi.fn((_event: string, cb: () => void) => {
      listeners.add(cb);
    }),
    removeEventListener: vi.fn((_event: string, cb: () => void) => {
      listeners.delete(cb);
    }),
  };
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn(() => mq),
  });
  return {
    setMatches: (next: boolean) => {
      mq.matches = next;
      for (const cb of listeners) cb();
    },
  };
};

describe("themePrefs", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to light when unset or invalid", () => {
    expect(getThemePreference()).toBe(DEFAULT_THEME);
    expect(DEFAULT_THEME).toBe("light");

    localStorage.setItem(THEME_KEY, "neon");
    expect(getThemePreference()).toBe("light");
  });

  it("persists and applies light and dark preferences", () => {
    setThemePreference("dark");
    expect(getThemePreference()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    setThemePreference("light");
    expect(getThemePreference()).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("resolves auto against prefers-color-scheme", () => {
    const media = mockMatchMedia(true);
    expect(resolveTheme("auto")).toBe("dark");
    expect(applyTheme("auto")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    media.setMatches(false);
    expect(resolveTheme("auto")).toBe("light");
    expect(applyTheme("auto")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("initTheme applies the stored preference on startup", () => {
    localStorage.setItem(THEME_KEY, "dark");
    expect(initTheme()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
