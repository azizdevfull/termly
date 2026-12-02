import type { ITheme } from "@xterm/xterm";
import type { Theme } from "@/lib/theme";

export interface Scheme {
  name: string;
  kind: Theme;
  colors: Required<
    Pick<
      ITheme,
      | "background"
      | "foreground"
      | "cursor"
      | "cursorAccent"
      | "selectionBackground"
      | "black"
      | "red"
      | "green"
      | "yellow"
      | "blue"
      | "magenta"
      | "cyan"
      | "white"
      | "brightBlack"
      | "brightRed"
      | "brightGreen"
      | "brightYellow"
      | "brightBlue"
      | "brightMagenta"
      | "brightCyan"
      | "brightWhite"
    >
  >;
}

export const SCHEMES = {
  "termly-dark": {
    name: "Termly Dark",
    kind: "dark",
    colors: {
      background: "#15161a",
      foreground: "#e2e4e9",
      cursor: "#34d399",
      cursorAccent: "#15161a",
      selectionBackground: "#3b82f655",
      black: "#2a2d35",
      red: "#f47c86",
      green: "#5fd4a0",
      yellow: "#f0c674",
      blue: "#7aa7ff",
      magenta: "#c79bff",
      cyan: "#5cd0db",
      white: "#c9cdd6",
      brightBlack: "#636a78",
      brightRed: "#ff9aa2",
      brightGreen: "#86e3b8",
      brightYellow: "#f7d794",
      brightBlue: "#9dbeff",
      brightMagenta: "#dab8ff",
      brightCyan: "#86e1e9",
      brightWhite: "#f5f6f8",
    },
  },
  "termly-light": {
    name: "Termly Light",
    kind: "light",
    colors: {
      background: "#fcfcfd",
      foreground: "#25272c",
      cursor: "#059669",
      cursorAccent: "#fcfcfd",
      selectionBackground: "#2f62d933",
      black: "#25272c",
      red: "#cf3341",
      green: "#1f8a5a",
      yellow: "#a36d00",
      blue: "#2f62d9",
      magenta: "#8a4fd8",
      cyan: "#0f8597",
      white: "#6b6f76",
      brightBlack: "#8a8f98",
      brightRed: "#e0505a",
      brightGreen: "#2ea36d",
      brightYellow: "#b07c00",
      brightBlue: "#4677e6",
      brightMagenta: "#9d66e6",
      brightCyan: "#1a9aad",
      brightWhite: "#3a3d42",
    },
  },
  "tokyo-night": {
    name: "Tokyo Night",
    kind: "dark",
    colors: {
      background: "#1a1b26",
      foreground: "#c0caf5",
      cursor: "#c0caf5",
      cursorAccent: "#1a1b26",
      selectionBackground: "#33467c",
      black: "#15161e",
      red: "#f7768e",
      green: "#9ece6a",
      yellow: "#e0af68",
      blue: "#7aa2f7",
      magenta: "#bb9af7",
      cyan: "#7dcfff",
      white: "#a9b1d6",
      brightBlack: "#414868",
      brightRed: "#f7768e",
      brightGreen: "#9ece6a",
      brightYellow: "#e0af68",
      brightBlue: "#7aa2f7",
      brightMagenta: "#bb9af7",
      brightCyan: "#7dcfff",
      brightWhite: "#c0caf5",
    },
  },
  "catppuccin-mocha": {
    name: "Catppuccin Mocha",
    kind: "dark",
    colors: {
      background: "#1e1e2e",
      foreground: "#cdd6f4",
      cursor: "#f5e0dc",
      cursorAccent: "#1e1e2e",
      selectionBackground: "#585b7088",
      black: "#45475a",
      red: "#f38ba8",
      green: "#a6e3a1",
      yellow: "#f9e2af",
      blue: "#89b4fa",
      magenta: "#f5c2e7",
      cyan: "#94e2d5",
      white: "#bac2de",
      brightBlack: "#585b70",
      brightRed: "#f38ba8",
      brightGreen: "#a6e3a1",
      brightYellow: "#f9e2af",
      brightBlue: "#89b4fa",
      brightMagenta: "#f5c2e7",
      brightCyan: "#94e2d5",
      brightWhite: "#a6adc8",
    },
  },
  "one-dark": {
    name: "One Dark",
    kind: "dark",
    colors: {
      background: "#282c34",
      foreground: "#abb2bf",
      cursor: "#528bff",
      cursorAccent: "#282c34",
      selectionBackground: "#3e4451",
      black: "#282c34",
      red: "#e06c75",
      green: "#98c379",
      yellow: "#e5c07b",
      blue: "#61afef",
      magenta: "#c678dd",
      cyan: "#56b6c2",
      white: "#abb2bf",
      brightBlack: "#5c6370",
      brightRed: "#e06c75",
      brightGreen: "#98c379",
      brightYellow: "#e5c07b",
      brightBlue: "#61afef",
      brightMagenta: "#c678dd",
      brightCyan: "#56b6c2",
      brightWhite: "#ffffff",
    },
  },
  dracula: {
    name: "Dracula",
    kind: "dark",
    colors: {
      background: "#282a36",
      foreground: "#f8f8f2",
      cursor: "#f8f8f2",
      cursorAccent: "#282a36",
      selectionBackground: "#44475a",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff",
    },
  },
  nord: {
    name: "Nord",
    kind: "dark",
    colors: {
      background: "#2e3440",
      foreground: "#d8dee9",
      cursor: "#d8dee9",
      cursorAccent: "#2e3440",
      selectionBackground: "#434c5e",
      black: "#3b4252",
      red: "#bf616a",
      green: "#a3be8c",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      magenta: "#b48ead",
      cyan: "#88c0d0",
      white: "#e5e9f0",
      brightBlack: "#4c566a",
      brightRed: "#bf616a",
      brightGreen: "#a3be8c",
      brightYellow: "#ebcb8b",
      brightBlue: "#81a1c1",
      brightMagenta: "#b48ead",
      brightCyan: "#8fbcbb",
      brightWhite: "#eceff4",
    },
  },
  "github-light": {
    name: "GitHub Light",
    kind: "light",
    colors: {
      background: "#ffffff",
      foreground: "#1f2328",
      cursor: "#0969da",
      cursorAccent: "#ffffff",
      selectionBackground: "#0969da33",
      black: "#24292f",
      red: "#cf222e",
      green: "#116329",
      yellow: "#4d2d00",
      blue: "#0969da",
      magenta: "#8250df",
      cyan: "#1b7c83",
      white: "#6e7781",
      brightBlack: "#57606a",
      brightRed: "#a40e26",
      brightGreen: "#1a7f37",
      brightYellow: "#633c01",
      brightBlue: "#218bff",
      brightMagenta: "#a475f9",
      brightCyan: "#3192aa",
      brightWhite: "#8c959f",
    },
  },
  "solarized-light": {
    name: "Solarized Light",
    kind: "light",
    colors: {
      background: "#fdf6e3",
      foreground: "#586e75",
      cursor: "#586e75",
      cursorAccent: "#fdf6e3",
      selectionBackground: "#eee8d5",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#93a1a1",
      brightBlack: "#657b83",
      brightRed: "#cb4b16",
      brightGreen: "#859900",
      brightYellow: "#b58900",
      brightBlue: "#268bd2",
      brightMagenta: "#6c71c4",
      brightCyan: "#2aa198",
      brightWhite: "#002b36",
    },
  },
} satisfies Record<string, Scheme>;

export type SchemeId = keyof typeof SCHEMES;
/** `auto` follows the app theme with the Termly pair. */
export type SchemeChoice = SchemeId | "auto";

export function resolveScheme(choice: SchemeChoice, app: Theme): Scheme {
  if (choice === "auto") return SCHEMES[`termly-${app}`];
  return SCHEMES[choice];
}
