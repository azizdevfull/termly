import { create } from "zustand";
import { appColors } from "@/lib/palette";
import { SCHEMES, type Scheme, type SchemeId } from "@/lib/terminal-themes";

export type Theme = "light" | "dark";

/** The color scheme used for each side of the light / dark switch. */
type Schemes = Record<Theme, SchemeId>;

interface ThemeState {
  theme: Theme;
  schemes: Schemes;
  /** Switches between the light and the dark scheme. */
  toggle: () => void;
  /** Uses a scheme for the whole app. */
  setScheme: (id: SchemeId) => void;
}

const KEY = "termly.theme";
const SCHEMES_KEY = "termly.schemes";
const DEFAULTS: Schemes = { light: "termly-light", dark: "termly-dark" };

const isScheme = (id: unknown): id is SchemeId =>
  typeof id === "string" && Object.hasOwn(SCHEMES, id);

function readJson(key: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage can be unavailable; fall back to the system preference.
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

function load(): { theme: Theme; schemes: Schemes } {
  const theme = initialTheme();
  const saved = readJson(SCHEMES_KEY);
  if (saved) {
    const pick = (kind: Theme) => {
      const id = saved[kind];
      return isScheme(id) && SCHEMES[id].kind === kind ? id : DEFAULTS[kind];
    };
    return { theme, schemes: { light: pick("light"), dark: pick("dark") } };
  }
  // Up to 0.16.1 the scheme colored only the terminal. One picked there now
  // colors the app; the Termly ones just mean the app's own look.
  const old = readJson("termly.terminal")?.scheme;
  if (!isScheme(old) || old === DEFAULTS[SCHEMES[old].kind])
    return { theme, schemes: DEFAULTS };
  const { kind } = SCHEMES[old];
  return { theme: kind, schemes: { ...DEFAULTS, [kind]: old } };
}

function apply({ theme, schemes }: Pick<ThemeState, "theme" | "schemes">) {
  const root = document.documentElement;
  const id = schemes[theme];
  root.classList.toggle("dark", theme === "dark");
  for (const [name, color] of Object.entries(appColors(SCHEMES[id]))) {
    // The Termly schemes are the variables in styles.css.
    if (id === DEFAULTS[theme]) root.style.removeProperty(name);
    else root.style.setProperty(name, color);
  }
  try {
    localStorage.setItem(KEY, theme);
    localStorage.setItem(SCHEMES_KEY, JSON.stringify(schemes));
  } catch {
    // Not persisting the theme is harmless.
  }
}

export const useTheme = create<ThemeState>((set) => ({
  ...load(),
  toggle: () => set((s) => ({ theme: s.theme === "dark" ? "light" : "dark" })),
  setScheme: (id) =>
    set((s) => {
      const { kind } = SCHEMES[id];
      return { theme: kind, schemes: { ...s.schemes, [kind]: id } };
    }),
}));

// Before the first render, so the window never shows other colors first.
apply(useTheme.getState());
useTheme.subscribe(apply);

/** The scheme in use now. */
export const useScheme = (): Scheme =>
  useTheme((s) => SCHEMES[s.schemes[s.theme]]);
