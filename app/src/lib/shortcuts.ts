import { openPalette } from "@/components/command-palette";
import { openSettings } from "@/components/settings-dialog";
import { useSnippets } from "@/lib/snippets";
import { useHosts } from "@/lib/hosts";
import { useMcp } from "@/lib/mcp";
import { useTabs } from "@/lib/tabs";
import { FONT_SIZE, useTerminalSettings } from "@/lib/terminal-settings";
import { type TextKey } from "@/lib/i18n";

/** Shown on the welcome screen; keep in sync with `handleShortcut`. */
export const SHORTCUTS: [string, TextKey][] = [
  ["Ctrl K", "Search hosts and actions"],
  ["Ctrl T", "Quick-open a terminal"],
  ["Ctrl W", "Close pane or tab"],
  ["Ctrl Shift D / E", "Split right / down"],
  ["Ctrl Shift ← →", "Move between panes"],
  ["Ctrl Shift B", "Broadcast to all panes"],
  ["Ctrl Shift S", "Run a snippet"],
  ["Ctrl S", "Save the open file"],
  ["Ctrl Tab", "Next tab (Shift: previous)"],
  ["Ctrl 1…9", "Go to tab"],
  ["Ctrl Shift N", "New host"],
  ["Ctrl Shift A", "AI activity panel"],
  ["Ctrl ,", "Settings"],
  ["Ctrl + / −", "Terminal font size (Ctrl 0 resets)"],
  ["Ctrl Shift C / V", "Copy / paste in terminal"],
];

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

/** Window-level shortcuts. Returns true when the key was handled. */
export function handleShortcut(e: KeyboardEvent): boolean {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey) return false;
  // Dialogs own the keyboard while open.
  if (document.querySelector('[role="dialog"], [role="alertdialog"]'))
    return false;

  const key = e.key.toLowerCase();
  const shift = e.shiftKey;
  const tabs = useTabs.getState();

  if (key === "k" && !shift) openPalette("all");
  else if (key === "t" && !shift) openPalette("hosts");
  else if (key === "w") tabs.closeFocused();
  else if (key === "d" && shift) tabs.split("row");
  else if (key === "e" && shift) tabs.split("column");
  else if (key === "b" && shift) tabs.toggleBroadcast();
  else if ((key === "arrowright" || key === "arrowdown") && shift)
    return tabs.cyclePane(1);
  else if ((key === "arrowleft" || key === "arrowup") && shift)
    return tabs.cyclePane(-1);
  else if (key === "s" && shift) {
    if (useSnippets.getState().snippets.length) openPalette("snippets");
    else useSnippets.getState().openDialog(true);
  } else if (key === "tab") cycle(shift ? -1 : 1);
  else if (key === "pagedown") cycle(1);
  else if (key === "pageup") cycle(-1);
  else if (!shift && /^[1-9]$/.test(key)) {
    const n = Number(key);
    const tab = n === 9 ? tabs.tabs.at(-1) : tabs.tabs[n - 1];
    if (tab) tabs.setActive(tab.id);
  } else if (key === "n" && shift) useHosts.getState().openEditor(null);
  else if (key === "a" && shift) useMcp.getState().togglePanel();
  else if (key === "," && !shift) openSettings();
  else if ((key === "=" || key === "+") && !shift)
    fontSize(useTerminalSettings.getState().fontSize + 1);
  else if (key === "+" && shift)
    fontSize(useTerminalSettings.getState().fontSize + 1);
  else if (key === "-" && !shift)
    fontSize(useTerminalSettings.getState().fontSize - 1);
  else if (key === "0" && !shift) fontSize(13);
  else return false;
  return true;
}
