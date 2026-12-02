import { create } from "zustand";
import { SCHEMES, type SchemeChoice } from "@/lib/terminal-themes";

export type CursorStyle = "bar" | "block" | "underline";

export interface TerminalSettings {
  scheme: SchemeChoice;
  fontSize: number;
  cursorStyle: CursorStyle;
  /** Reopen last session's tabs and panes on start. */
  restoreTabs: boolean;
  /** Reconnect by itself when the connection drops. */
  autoReconnect: boolean;
}

export const FONT_SIZE = { min: 10, max: 22 } as const;

const KEY = "termly.terminal";
const DEFAULTS: TerminalSettings = {
  scheme: "auto",
  fontSize: 13,
  cursorStyle: "bar",
  restoreTabs: true,
  autoReconnect: true,
};

function load(): TerminalSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<TerminalSettings>;
    return {
      scheme:
        saved.scheme === "auto" || (saved.scheme && saved.scheme in SCHEMES)
          ? saved.scheme
          : DEFAULTS.scheme,
      fontSize:
        typeof saved.fontSize === "number"
          ? Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, saved.fontSize))
          : DEFAULTS.fontSize,
      cursorStyle:
        saved.cursorStyle === "block" || saved.cursorStyle === "underline"
          ? saved.cursorStyle
          : DEFAULTS.cursorStyle,
      restoreTabs:
        typeof saved.restoreTabs === "boolean"
          ? saved.restoreTabs
          : DEFAULTS.restoreTabs,
      autoReconnect:
        typeof saved.autoReconnect === "boolean"
          ? saved.autoReconnect
          : DEFAULTS.autoReconnect,
    };
  } catch {
    return DEFAULTS;
  }
}

export const useTerminalSettings = create<
  TerminalSettings & { set: (patch: Partial<TerminalSettings>) => void }
>((set, get) => ({
  ...load(),
  set: (patch) => {
    set(patch);
    const { scheme, fontSize, cursorStyle, restoreTabs, autoReconnect } = get();
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          scheme,
          fontSize,
          cursorStyle,
          restoreTabs,
          autoReconnect,
        }),
      );
    } catch {
      // Settings still apply for this run.
    }
  },
}));
