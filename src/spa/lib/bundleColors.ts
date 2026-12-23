import { findMd1Hue } from "./md1Palette";
import type { ResolvedTheme } from "./themePrefs";

/**
 * Hand-tuned Material Design 1 200-300 foreground equivalents for built-in
 * categories, preset bundle colors, and view accents on #424242 dark cards.
 * Every value clears WCAG AA (4.5:1) against #424242 while staying recognizable.
 */
const DARK_FG_MAP: Record<string, string> = {
  "#4285F4": "#8AB4F8", // Blue
  "#34A853": "#81C784", // Finance / Green
  "#FBBC04": "#FFD54F", // Yellow / Amber
  "#EA4335": "#EF9A9A", // Social / Red
  "#FF6D01": "#FFB74D", // Updates / Orange
  "#9C27B0": "#D5A1DF", // Travel / Purple
  "#00BCD4": "#4DD0E1", // Promos / Cyan
  "#795548": "#BCAAA4", // Purchases / Brown
  "#174EA6": "#82B1FF", // Forums / Deep Blue
  "#607D8B": "#B0BEC5", // Blue Grey
  "#E91E63": "#F48FB1", // Pink
  "#009688": "#80CBC4", // Teal
  "#673AB7": "#C2B0E4", // Deep Purple
  "#3F51B5": "#A9B2E0", // Trips / Indigo
  "#111111": "#E0E0E0", // Personal / Inbox
  "#9AA0A6": "#BDBDBD", // Fallback neutral
};

/**
 * Darkened MD1 700-800 app bar backgrounds for dark mode, matching Inbox's
 * #2552A8 header bar so colored views stay cohesive behind white text.
 */
const DARK_HEADER_MAP: Record<string, string> = {
  "#4285F4": "#2552A8", // Inbox / Blue
  "#34A853": "#1E6B34", // Finance / Green
  "#FBBC04": "#8D6300", // Yellow / Amber
  "#EA4335": "#9E251B", // Social / Red
  "#FF6D01": "#A84400", // Updates / Orange
  "#9C27B0": "#6A1B7A", // Travel / Purple
  "#00BCD4": "#006D7A", // Promos / Cyan
  "#795548": "#4E342E", // Purchases / Brown
  "#174EA6": "#133C7F", // Forums / Deep Blue
  "#607D8B": "#37474F", // Blue Grey
  "#E91E63": "#9C1444", // Pink
  "#009688": "#00635A", // Teal
  "#673AB7": "#452780", // Deep Purple
  "#DF742C": "#9E4C14", // Snoozed
  "#C5221F": "#8C1816", // Drafts
  "#5CA46F": "#2E6B3F", // Done
  "#3F51B5": "#283593", // Trips
  "#546E7A": "#37474F", // Search
  "#5F6368": "#212121", // Selection contextual bar
  "#111111": "#212121", // Personal
  "#9AA0A6": "#424242", // Fallback
};

/** MD1 dark card surface (#424242) luminance, used by the fallback contrast lift. */
const DARK_CARD_LUMINANCE = 0.05448;
const MIN_AA_CONTRAST = 4.5;

const parseHex = (color: string): [number, number, number] | null => {
  const trimmed = color.trim();
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (!match) return null;
  let hex = match[1]!;
  if (hex.length === 3) {
    hex = hex[0]! + hex[0]! + hex[1]! + hex[1]! + hex[2]! + hex[2]!;
  }
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
};

const toHex = (r: number, g: number, b: number): string =>
  "#" +
  [r, g, b]
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

const normalizeHex = (color: string): string | null => {
  const rgb = parseHex(color);
  return rgb ? toHex(rgb[0], rgb[1], rgb[2]) : null;
};

const srgbToLinear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export const relativeLuminance = (r: number, g: number, b: number): number =>
  0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);

export const contrastRatio = (l1: number, l2: number): number => {
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
};

const rgbToHsl = (r: number, g: number, b: number): [number, number, number] => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
};

const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number): number => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(h + 1 / 3) * 255),
    Math.round(hue2rgb(h) * 255),
    Math.round(hue2rgb(h - 1 / 3) * 255),
  ];
};

/**
 * Returns a foreground-safe version of a bundle or accent color for the
 * active theme. In light mode the canonical color is returned unchanged.
 */
export const bundleForegroundColor = (color: string, theme: ResolvedTheme): string => {
  if (theme !== "dark") return color;
  const norm = normalizeHex(color);
  if (!norm) return color;
  const mapped = DARK_FG_MAP[norm];
  if (mapped) return mapped;

  // Prefer an official MD1 300 or 200 shade from the same hue when it clears AA.
  const hue = findMd1Hue(norm);
  if (hue) {
    for (const shade of [300, 200] as const) {
      const candidate = parseHex(hue[shade]);
      if (candidate && contrastRatio(relativeLuminance(...candidate), DARK_CARD_LUMINANCE) >= MIN_AA_CONTRAST) {
        return hue[shade];
      }
    }
  }

  const rgb = parseHex(norm)!;
  if (contrastRatio(relativeLuminance(...rgb), DARK_CARD_LUMINANCE) >= MIN_AA_CONTRAST) {
    return norm;
  }

  // Fallback for arbitrary custom hexes: lift lightness (and gently soften
  // extreme saturation) until it meets WCAG AA on #424242.
  const [h, s, l0] = rgbToHsl(...rgb);
  const sat = Math.min(s, 0.72);
  let lo = l0;
  let hi = 0.92;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const candidate = hslToRgb(h, sat, mid);
    if (contrastRatio(relativeLuminance(...candidate), DARK_CARD_LUMINANCE) >= MIN_AA_CONTRAST) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return toHex(...hslToRgb(h, sat, hi));
};

/**
 * Returns an app-bar background version of a view or bundle color for the
 * active theme. In dark mode, bright hues are darkened to MD1 700-800 shades
 * so white header text stays crisp and cohesive with Inbox's #2552A8 bar.
 */
export const headerBackgroundColor = (color: string, theme: ResolvedTheme): string => {
  if (theme !== "dark") return color;
  const norm = normalizeHex(color);
  if (!norm) return color;
  const mapped = DARK_HEADER_MAP[norm];
  if (mapped) return mapped;

  // Prefer an official MD1 700/800/900 shade from the same hue when it clears AA against white.
  const hue = findMd1Hue(norm);
  if (hue) {
    for (const shade of [700, 800, 900] as const) {
      const candidate = parseHex(hue[shade]);
      if (candidate && contrastRatio(relativeLuminance(...candidate), 1) >= MIN_AA_CONTRAST) {
        return hue[shade];
      }
    }
  }

  const rgb = parseHex(norm)!;
  const [h, s, l0] = rgbToHsl(...rgb);
  const sat = Math.min(s, 0.7);
  let lo = 0.14;
  let hi = Math.min(l0, 0.36);
  if (contrastRatio(relativeLuminance(...hslToRgb(h, sat, hi)), 1) >= MIN_AA_CONTRAST) {
    return toHex(...hslToRgb(h, sat, hi));
  }
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(relativeLuminance(...hslToRgb(h, sat, mid)), 1) >= MIN_AA_CONTRAST) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return toHex(...hslToRgb(h, sat, lo));
};
