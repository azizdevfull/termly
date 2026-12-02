import { create } from "zustand";

/**
 * Ctrl and Alt for phone keyboards, which have neither. Tapping one arms it
 * for the next key typed; it then turns off by itself.
 */
export const useKeyBar = create<{
  ctrl: boolean;
  alt: boolean;
  toggle: (key: "ctrl" | "alt") => void;
}>((set) => ({
  ctrl: false,
  alt: false,
  toggle: (key) => set((s) => ({ ...s, [key]: !s[key] })),
}));

/** Ctrl+letter as a terminal control character, e.g. `c` → ETX (^C). */
function control(ch: string): string {
  const code = ch.toUpperCase().charCodeAt(0);
  // @ A–Z [ \ ] ^ _ map to 0–31; Ctrl+? is DEL.
  if (code >= 64 && code <= 95) return String.fromCharCode(code - 64);
  if (ch === "?") return "\x7f";
  if (ch === " " || ch === "2") return "\x00";
  return ch;
}

/** Applies armed Ctrl/Alt to typed input, then disarms them. */
export function applyModifiers(data: string): string {
  const { ctrl, alt } = useKeyBar.getState();
  if (!ctrl && !alt) return data;
  useKeyBar.setState({ ctrl: false, alt: false });
  let out = data;
  if (ctrl && [...data].length === 1) out = control(data);
  if (alt) out = `\x1b${out}`;
  return out;
}
