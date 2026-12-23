/**
 * Official Material Design 1 (2014) color palette — the 19 base hues.
 * https://m1.material.io/style/color.html
 *
 * Each hue provides the shades used across light/dark surfaces, bundle icons,
 * and app-bar headers so callers never hardcode raw MD1 hexes.
 */
export interface Md1Hue {
  readonly name: string;
  readonly 200: string;
  readonly 300: string;
  readonly 500: string;
  readonly 600: string;
  readonly 700: string;
  readonly 800: string;
  readonly 900: string;
}

export const MD1 = {
  red: {
    name: "Red",
    200: "#EF9A9A",
    300: "#E57373",
    500: "#F44336",
    600: "#E53935",
    700: "#D32F2F",
    800: "#C62828",
    900: "#B71C1C",
  },
  pink: {
    name: "Pink",
    200: "#F48FB1",
    300: "#F06292",
    500: "#E91E63",
    600: "#D81B60",
    700: "#C2185B",
    800: "#AD1457",
    900: "#880E4F",
  },
  purple: {
    name: "Purple",
    200: "#CE93D8",
    300: "#BA68C8",
    500: "#9C27B0",
    600: "#8E24AA",
    700: "#7B1FA2",
    800: "#6A1B9A",
    900: "#4A148C",
  },
  deepPurple: {
    name: "Deep purple",
    200: "#B39DDB",
    300: "#9575CD",
    500: "#673AB7",
    600: "#5E35B1",
    700: "#512DA8",
    800: "#4527A0",
    900: "#311B92",
  },
  indigo: {
    name: "Indigo",
    200: "#9FA8DA",
    300: "#7986CB",
    500: "#3F51B5",
    600: "#3949AB",
    700: "#303F9F",
    800: "#283593",
    900: "#1A237E",
  },
  blue: {
    name: "Blue",
    200: "#90CAF9",
    300: "#64B5F6",
    500: "#2196F3",
    600: "#1E88E5",
    700: "#1976D2",
    800: "#1565C0",
    900: "#0D47A1",
  },
  lightBlue: {
    name: "Light blue",
    200: "#81D4FA",
    300: "#4FC3F7",
    500: "#03A9F4",
    600: "#039BE5",
    700: "#0288D1",
    800: "#0277BD",
    900: "#01579B",
  },
  cyan: {
    name: "Cyan",
    200: "#80DEEA",
    300: "#4DD0E1",
    500: "#00BCD4",
    600: "#00ACC1",
    700: "#0097A7",
    800: "#00838F",
    900: "#006064",
  },
  teal: {
    name: "Teal",
    200: "#80CBC4",
    300: "#4DB6AC",
    500: "#009688",
    600: "#00897B",
    700: "#00796B",
    800: "#00695C",
    900: "#004D40",
  },
  green: {
    name: "Green",
    200: "#A5D6A7",
    300: "#81C784",
    500: "#4CAF50",
    600: "#43A047",
    700: "#388E3C",
    800: "#2E7D32",
    900: "#1B5E20",
  },
  lightGreen: {
    name: "Light green",
    200: "#C5E1A5",
    300: "#AED581",
    500: "#8BC34A",
    600: "#7CB342",
    700: "#689F38",
    800: "#558B2F",
    900: "#33691E",
  },
  lime: {
    name: "Lime",
    200: "#E6EE9C",
    300: "#DCE775",
    500: "#CDDC39",
    600: "#C0CA33",
    700: "#AFB42B",
    800: "#9E9D24",
    900: "#827717",
  },
  yellow: {
    name: "Yellow",
    200: "#FFF59D",
    300: "#FFF176",
    500: "#FFEB3B",
    600: "#FDD835",
    700: "#FBC02D",
    800: "#F9A825",
    900: "#F57F17",
  },
  amber: {
    name: "Amber",
    200: "#FFE082",
    300: "#FFD54F",
    500: "#FFC107",
    600: "#FFB300",
    700: "#FFA000",
    800: "#FF8F00",
    900: "#FF6F00",
  },
  orange: {
    name: "Orange",
    200: "#FFCC80",
    300: "#FFB74D",
    500: "#FF9800",
    600: "#FB8C00",
    700: "#F57C00",
    800: "#EF6C00",
    900: "#E65100",
  },
  deepOrange: {
    name: "Deep orange",
    200: "#FFAB91",
    300: "#FF8A65",
    500: "#FF5722",
    600: "#F4511E",
    700: "#E64A19",
    800: "#D84315",
    900: "#BF360C",
  },
  brown: {
    name: "Brown",
    200: "#BCAAA4",
    300: "#A1887F",
    500: "#795548",
    600: "#6D4C41",
    700: "#5D4037",
    800: "#4E342E",
    900: "#3E2723",
  },
  grey: {
    name: "Grey",
    200: "#EEEEEE",
    300: "#E0E0E0",
    500: "#9E9E9E",
    600: "#757575",
    700: "#616161",
    800: "#424242",
    900: "#212121",
  },
  blueGrey: {
    name: "Blue grey",
    200: "#B0BEC5",
    300: "#90A4AE",
    500: "#607D8B",
    600: "#546E7A",
    700: "#455A64",
    800: "#37474F",
    900: "#263238",
  },
} as const satisfies Record<string, Md1Hue>;

export type Md1HueKey = keyof typeof MD1;

export const MD1_HUES: readonly Md1Hue[] = Object.values(MD1);

/** Looks up the MD1 hue containing any of its shades (case-insensitive). */
const HUE_BY_HEX = new Map<string, Md1Hue>();
for (const hue of MD1_HUES) {
  for (const shade of [200, 300, 500, 600, 700, 800, 900] as const) {
    HUE_BY_HEX.set(hue[shade].toUpperCase(), hue);
  }
}

export const findMd1Hue = (hex: string): Md1Hue | undefined =>
  HUE_BY_HEX.get(hex.trim().toUpperCase());
