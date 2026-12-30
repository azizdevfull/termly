import { create } from "zustand";
import { openPalette } from "@/components/command-palette";
import { openSettings } from "@/components/settings-dialog";
import { useSnippets } from "@/lib/snippets";
import { useHosts } from "@/lib/hosts";
import { useMcp } from "@/lib/mcp";
import { toggleShare } from "@/lib/shared-terminals";
import { useTabs } from "@/lib/tabs";
import { FONT_SIZE, useTerminalSettings } from "@/lib/terminal-settings";
import { type TextKey } from "@/lib/i18n";

/**
 * A key combination: `Mod`, `Alt`, `Shift` in this order, then the key, e.g.
 * `Mod+Shift+C`. `Mod` is Ctrl, or Cmd on a Mac keyboard.
 */
export type Combo = string;

interface ActionDef {
  label: TextKey;
  /** `app` works everywhere, the others only where the focus is. */
  scope: "app" | "terminal" | "editor";
  keys: Combo[];
}

const def = (
  scope: ActionDef["scope"],
  label: TextKey,
  ...keys: Combo[]
): ActionDef => ({ scope, label, keys });

export const ACTIONS = {
  palette: def("app", "Search hosts and actions", "Mod+K"),
  quickOpen: def("app", "Quick-open a terminal", "Mod+T"),
  closePane: def("app", "Close pane or tab", "Mod+W", "Mod+Shift+W"),
  splitRight: def("app", "Split right", "Mod+Shift+D"),
  splitDown: def("app", "Split down", "Mod+Shift+E"),
  nextPane: def("app", "Next pane", "Mod+Shift+Right", "Mod+Shift+Down"),
  previousPane: def("app", "Previous pane", "Mod+Shift+Left", "Mod+Shift+Up"),
  broadcast: def("app", "Broadcast to all panes", "Mod+Shift+B"),
  snippets: def("app", "Run a snippet", "Mod+Shift+S"),
  share: def("app", "Share terminal with AI", "Mod+Shift+L"),
  nextTab: def("app", "Next tab", "Mod+Tab", "Mod+PageDown"),
  previousTab: def("app", "Previous tab", "Mod+Shift+Tab", "Mod+PageUp"),
  newHost: def("app", "New host", "Mod+Shift+N"),
  activity: def("app", "AI activity panel", "Mod+Shift+A"),
  settings: def("app", "Settings", "Mod+,"),
  copy: def("terminal", "Copy", "Mod+Shift+C", "Mod+C"),
  paste: def("terminal", "Paste", "Mod+Shift+V"),
  find: def("terminal", "Find in terminal", "Mod+F"),
  fontLarger: def("app", "Larger font", "Mod+=", "Mod+Shift+="),
  fontSmaller: def("app", "Smaller font", "Mod+-"),
  fontReset: def("app", "Default font size", "Mod+0"),
  save: def("editor", "Save the open file", "Mod+S"),
} satisfies Record<string, ActionDef>;

export type ActionId = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as ActionId[];

/** Where each action is listed in the shortcut settings. */
export const TERMINAL_ACTIONS: ActionId[] = [
  "copy",
  "paste",
  "find",
  "fontLarger",
  "fontSmaller",
  "fontReset",
];

// ---- Keys ------------------------------------------------------------------

const NAMED: Record<string, string> = {
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  " ": "Space",
};
const PLAIN = new Set([
  "Tab",
  "Enter",
  "Backspace",
  "Insert",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);
const CODES: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  NumpadAdd: "=",
  NumpadSubtract: "-",
};

function keyName(e: KeyboardEvent): string | null {
  const { key, code } = e;
  if (key in NAMED) return NAMED[key];
  if (PLAIN.has(key) || /^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key;
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  if (key === "+" || key === "=") return "=";
  if (key === "-") return "-";
  // By position: Shift changes the character, and a layout such as Cyrillic
  // has no Latin letters at all.
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (digit) return digit[1];
  if (!e.shiftKey && /^[!-/:-@[-`{-~]$/.test(key)) return key;
  if (code in CODES) return CODES[code];
  const letter = /^Key([A-Z])$/.exec(code);
  return letter ? letter[1] : null;
}

/** The combination being pressed; null for a modifier alone. */
export function comboOf(e: KeyboardEvent): Combo | null {
  // AltGr types characters, and Windows reports it as Ctrl+Alt.
  if (e.isComposing || e.getModifierState("AltGraph")) return null;
  const key = keyName(e);
  if (!key) return null;
  return [
    (e.ctrlKey || e.metaKey) && "Mod",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    key,
  ]
    .filter(Boolean)
    .join("+");
}

/** Whether a combination can be a shortcut without taking a key from typing. */
export function usable(combo: Combo): boolean {
  return (
    /^(Mod\+|Alt\+)/.test(combo) || /^(Shift\+)?(F\d+|Insert)$/.test(combo)
  );
}

const ARROWS: Record<string, string> = {
  Left: "←",
  Right: "→",
  Up: "↑",
  Down: "↓",
};

/** `Mod+Shift+C` → `Ctrl Shift C`. */
export const showCombo = (combo: Combo): string =>
  combo
    .split("+")
    .map((k) => (k === "Mod" ? "Ctrl" : (ARROWS[k] ?? k)))
    .join(" ");

// ---- The user's choices ----------------------------------------------------

const STORE = "termly.shortcuts";

type Custom = Partial<Record<ActionId, Combo[]>>;

function load(): Custom {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(
      Object.entries(saved).filter(
        ([id, keys]) =>
          Object.hasOwn(ACTIONS, id) &&
          Array.isArray(keys) &&
          keys.every((k) => typeof k === "string" && usable(k)),
      ),
    );
  } catch {
    return {};
  }
}

/** Only what differs from the defaults. An empty list turns an action's keys off. */
export const useShortcuts = create<{ custom: Custom }>(() => ({
  custom: load(),
}));

function store(custom: Custom) {
  useShortcuts.setState({ custom });
  try {
    localStorage.setItem(STORE, JSON.stringify(custom));
  } catch {
    // They still apply for this run.
  }
}

export const keysOf = (
  id: ActionId,
  custom: Custom = useShortcuts.getState().custom,
): Combo[] => custom[id] ?? ACTIONS[id].keys;

/** The action that has `combo`. The user's own choices go before defaults. */
export function actionFor(combo: Combo): ActionId | undefined {
  const { custom } = useShortcuts.getState();
  const has = (id: ActionId) => keysOf(id, custom).includes(combo);
  return ACTION_IDS.find((id) => custom[id] && has(id)) ?? ACTION_IDS.find(has);
}

/** Gives `combo` to `id`, taking it from the action that had it. */
export function addKey(id: ActionId, combo: Combo) {
  const custom = { ...useShortcuts.getState().custom };
  for (const other of ACTION_IDS)
    if (other !== id && keysOf(other, custom).includes(combo))
      custom[other] = keysOf(other, custom).filter((k) => k !== combo);
  const own = keysOf(id, custom);
  if (!own.includes(combo)) custom[id] = [...own, combo];
  store(custom);
}

export function removeKey(id: ActionId, combo: Combo) {
  const { custom } = useShortcuts.getState();
  store({ ...custom, [id]: keysOf(id, custom).filter((k) => k !== combo) });
}

/** Back to the default keys, taking them from actions that got them since. */
export function resetKeys(id: ActionId) {
  const custom = { ...useShortcuts.getState().custom };
  delete custom[id];
  for (const other of ACTION_IDS) {
    const keys = custom[other];
    if (keys) custom[other] = keys.filter((k) => !ACTIONS[id].keys.includes(k));
  }
  store(custom);
}

export const resetAllKeys = () => store({});

/** The first keys of an action for display, or undefined when it has none. */
export function useKeys(id: ActionId): string | undefined {
  const first = useShortcuts((s) => keysOf(id, s.custom)[0]);
  return first && showCombo(first);
}

/** Whether the pressed keys belong to `id`. */
export function isAction(e: KeyboardEvent, id: ActionId): boolean {
  const combo = comboOf(e);
  return combo !== null && actionFor(combo) === id;
}

// ---- Running them ----------------------------------------------------------

function cycle(step: number) {
  const { tabs, active, setActive } = useTabs.getState();
  const i = tabs.findIndex((t) => t.id === active);
  const next = tabs[(i + step + tabs.length) % tabs.length];
  if (next) setActive(next.id);
}

function fontSize(size: number) {
  const clamped = Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, size));
  useTerminalSettings.getState().set({ fontSize: clamped });
}

const tabsState = () => useTabs.getState();
const currentSize = () => useTerminalSettings.getState().fontSize;

/** App-wide actions; false when there was nothing to do. */
const RUN: Partial<Record<ActionId, () => unknown>> = {
  palette: () => openPalette("all"),
  quickOpen: () => openPalette("hosts"),
  closePane: () => tabsState().closeFocused(),
  splitRight: () => tabsState().split("row"),
  splitDown: () => tabsState().split("column"),
  nextPane: () => tabsState().cyclePane(1),
  previousPane: () => tabsState().cyclePane(-1),
  broadcast: () => tabsState().toggleBroadcast(),
  snippets: () => {
    if (useSnippets.getState().snippets.length) openPalette("snippets");
    else useSnippets.getState().openDialog(true);
  },
  share: toggleShare,
  nextTab: () => cycle(1),
  previousTab: () => cycle(-1),
  newHost: () => useHosts.getState().openEditor(null),
  activity: () => useMcp.getState().togglePanel(),
  settings: openSettings,
  fontLarger: () => fontSize(currentSize() + 1),
  fontSmaller: () => fontSize(currentSize() - 1),
  fontReset: () => fontSize(13),
};

/** Window-level shortcuts. Returns true when the key was handled. */
export function handleShortcut(e: KeyboardEvent): boolean {
  const combo = comboOf(e);
  if (!combo || !usable(combo)) return false;
  // Dialogs own the keyboard while open.
  if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
    return false;

  const action = actionFor(combo);
  if (action) {
    const run = RUN[action];
    return !!run && run() !== false;
  }
  const tab = /^Mod\+([1-9])$/.exec(combo);
  if (!tab) return false;
  const { tabs, setActive } = tabsState();
  const n = Number(tab[1]);
  const target = n === 9 ? tabs.at(-1) : tabs[n - 1];
  if (target) setActive(target.id);
  return true;
}
