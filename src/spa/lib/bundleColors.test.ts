import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../../shared/categories";
import { PRESET_COLORS } from "../components/settings/bundleForm";
import {
  bundleForegroundColor,
  contrastRatio,
  headerBackgroundColor,
  relativeLuminance,
} from "./bundleColors";

const hexLuminance = (hex: string): number => {
  const clean = hex.replace("#", "");
  return relativeLuminance(
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  );
};

const DARK_CARD_LUM = hexLuminance("#424242");

describe("bundleColors", () => {
  it("returns light mode colors unchanged", () => {
    expect(bundleForegroundColor("#795548", "light")).toBe("#795548");
    expect(headerBackgroundColor("#DF742C", "light")).toBe("#DF742C");
  });

  it("ensures all built-in categories meet WCAG AA on MD1 #424242 cards in dark mode", () => {
    for (const meta of Object.values(CATEGORIES)) {
      const dark = bundleForegroundColor(meta.color, "dark");
      const ratio = contrastRatio(hexLuminance(dark), DARK_CARD_LUM);
      expect(ratio, `${meta.name} (${meta.color} -> ${dark})`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("ensures all preset custom bundle colors meet WCAG AA on #424242 in dark mode", () => {
    for (const color of PRESET_COLORS) {
      const dark = bundleForegroundColor(color, "dark");
      const ratio = contrastRatio(hexLuminance(dark), DARK_CARD_LUM);
      expect(ratio, `${color} -> ${dark}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("lifts arbitrary dark custom hexes to meet WCAG AA in dark mode", () => {
    const dark = bundleForegroundColor("#2a1a40", "dark");
    expect(contrastRatio(hexLuminance(dark), DARK_CARD_LUM)).toBeGreaterThanOrEqual(4.5);
  });

  it("darkens all preset and view header colors to maintain >= 4.5:1 contrast with white text", () => {
    const headers = [
      ...PRESET_COLORS,
      ...Object.values(CATEGORIES).map((m) => m.color),
      "#DF742C",
      "#C5221F",
      "#5CA46F",
      "#3F51B5",
      "#546E7A",
      "#5f6368",
      "#80deea", // arbitrary bright custom color
    ];
    for (const color of headers) {
      const dark = headerBackgroundColor(color, "dark");
      const ratio = contrastRatio(hexLuminance(dark), 1);
      expect(ratio, `header ${color} -> ${dark}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("passes CSS variables through unchanged", () => {
    expect(headerBackgroundColor("var(--color-md-header)", "dark")).toBe("var(--color-md-header)");
  });
});
