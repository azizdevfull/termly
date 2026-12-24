import { create } from "zustand";
import type { Host } from "@/lib/hosts";
import { useTerminalSettings } from "@/lib/terminal-settings";

/** One terminal inside a tab. */
export interface Pane {
  id: string;
  hostId: string;
  title: string;
}

/** How panes are laid out: side by side or stacked. */
export type SplitDir = "row" | "column";

export interface TerminalTab {
  id: string;
  kind: "terminal";
  panes: Pane[];
  /** Pane that gets keyboard input. */
  focused: string;
  dir: SplitDir;
  /** Typing in one pane goes to every pane of the tab. */
  broadcast: boolean;
}

/** Two-pane file manager: this computer and one host over SFTP. */
export interface FilesTab {
  id: string;
  kind: "files";
  hostId: string;
  title: string;
}

export type Tab =
  | { id: "welcome"; kind: "welcome" }
  | { id: "whats-new"; kind: "whats-new" }
  | TerminalTab
  | FilesTab;

export const MAX_PANES = 4;

interface TabsState {
  tabs: Tab[];
  active: string;
  openTerminal: (host: Host) => void;
  /** Opens a file manager tab for `host`. */
  openFiles: (host: Host) => void;
  /** Opens the "What's new" tab, or switches to it. */
  openWhatsNew: () => void;
  /** Adds a pane to the active tab: `host`, or the focused pane's host. */
  split: (dir: SplitDir, host?: Host) => void;
  close: (id: string) => void;
  /** Closes the focused pane, or the tab when it has one pane. */
  closeFocused: () => void;
  closePane: (tabId: string, paneId: string) => void;
  focusPane: (tabId: string, paneId: string) => void;
  /** Moves focus to the next (`1`) or previous (`-1`) pane. */
  cyclePane: (step: number) => boolean;
  toggleBroadcast: () => void;
  setActive: (id: string) => void;
}

const welcome: Tab = { id: "welcome", kind: "welcome" };

export function tabTitle(tab: Tab): string {
  if (tab.kind === "welcome") return "Welcome";
  if (tab.kind === "whats-new") return "What's new";
  if (tab.kind === "files") return `${tab.title} · Files`;
  const first = tab.panes[0]?.title ?? "Terminal";
  return tab.panes.length > 1 ? `${first} +${tab.panes.length - 1}` : first;
}

export const activeTerminal = (): TerminalTab | undefined => {
  const { tabs, active } = useTabs.getState();
  const tab = tabs.find((t) => t.id === active);
  return tab?.kind === "terminal" ? tab : undefined;
};

const pane = (host: { id: string; alias: string }): Pane => ({
  id: crypto.randomUUID(),
  hostId: host.id,
  title: host.alias,
});

const mapTab = (
  tabs: Tab[],
  id: string,
  fn: (t: TerminalTab) => TerminalTab,
): Tab[] => tabs.map((t) => (t.id === id && t.kind === "terminal" ? fn(t) : t));

// ---- Session restore -------------------------------------------------------

const KEY = "termly.tabs";

interface Saved {
  tabs: {
    /** Absent for terminal tabs (the only kind saved before). */
    kind?: "files";
    panes: { hostId: string; title: string }[];
    dir: SplitDir;
  }[];
  active: number;
}

function restore(): Pick<TabsState, "tabs" | "active"> {
  const empty = { tabs: [welcome], active: "welcome" };
  if (!useTerminalSettings.getState().restoreTabs) return empty;
  try {
    const saved = JSON.parse(
      localStorage.getItem(KEY) ?? "null",
    ) as Saved | null;
    if (!saved || !Array.isArray(saved.tabs)) return empty;
    const tabs: Tab[] = [welcome];
    for (const t of saved.tabs) {
      const panes = (Array.isArray(t.panes) ? t.panes : [])
        .filter((p) => typeof p.hostId === "string")
        .slice(0, MAX_PANES)
        .map((p) => pane({ id: p.hostId, alias: String(p.title ?? "") }));
      if (!panes.length) continue;
      if (t.kind === "files") {
        tabs.push({
          id: crypto.randomUUID(),
          kind: "files",
          hostId: panes[0].hostId,
          title: panes[0].title,
        });
        continue;
      }
      tabs.push({
        id: crypto.randomUUID(),
        kind: "terminal",
        panes,
        focused: panes[0].id,
        dir: t.dir === "column" ? "column" : "row",
        broadcast: false,
      });
    }
    const active = tabs[saved.active + 1] ?? tabs.at(-1) ?? welcome;
    return { tabs, active: active.id };
  } catch {
    return empty;
  }
}

function persist(s: Pick<TabsState, "tabs" | "active">) {
  const kept = s.tabs.filter(
    (t): t is TerminalTab | FilesTab =>
      t.kind === "terminal" || t.kind === "files",
  );
  const saved: Saved = {
    tabs: kept.map((t) =>
      t.kind === "files"
        ? {
            kind: "files",
            panes: [{ hostId: t.hostId, title: t.title }],
            dir: "row",
          }
        : {
            panes: t.panes.map(({ hostId, title }) => ({ hostId, title })),
            dir: t.dir,
          },
    ),
    active: kept.findIndex((t) => t.id === s.active),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Tabs still work; they are just not restored next time.
  }
}

// ---- Store -----------------------------------------------------------------

export const useTabs = create<TabsState>((set, get) => ({
  ...restore(),

  openTerminal: (host) => {
    const p = pane(host);
    const tab: TerminalTab = {
      id: crypto.randomUUID(),
      kind: "terminal",
      panes: [p],
      focused: p.id,
      dir: "row",
      broadcast: false,
    };
    set((s) => ({ tabs: [...s.tabs, tab], active: tab.id }));
  },

  openFiles: (host) => {
    const tab: FilesTab = {
      id: crypto.randomUUID(),
      kind: "files",
      hostId: host.id,
      title: host.alias,
    };
    set((s) => ({ tabs: [...s.tabs, tab], active: tab.id }));
  },

  openWhatsNew: () => {
    set((s) => ({
      tabs: s.tabs.some((t) => t.id === "whats-new")
        ? s.tabs
        : [...s.tabs, { id: "whats-new", kind: "whats-new" }],
      active: "whats-new",
    }));
  },

  split: (dir, host) => {
    const tab = activeTerminal();
    if (!tab) {
      if (host) get().openTerminal(host);
      return;
    }
    if (tab.panes.length >= MAX_PANES) return;
    const from = tab.panes.find((p) => p.id === tab.focused) ?? tab.panes[0];
    const p = host ? pane(host) : pane({ id: from.hostId, alias: from.title });
    set((s) => ({
      tabs: mapTab(s.tabs, tab.id, (t) => ({
        ...t,
        // The first split decides the direction; later ones fill the grid.
        dir: t.panes.length === 1 ? dir : t.dir,
        panes: [...t.panes, p],
        focused: p.id,
      })),
    }));
  },

  close: (id) => {
    if (id === "welcome") return;
    const { tabs, active } = get();
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const next = tabs.filter((t) => t.id !== id);
    const neighbour = next[Math.min(i, next.length - 1)] ?? welcome;
    set({
      tabs: next.length ? next : [welcome],
      active: active === id ? neighbour.id : active,
    });
  },

  closeFocused: () => {
    const tab = activeTerminal();
    if (!tab) {
      const { active } = get();
      if (active !== "welcome") get().close(active);
      return;
    }
    get().closePane(tab.id, tab.focused);
  },

  closePane: (tabId, paneId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (tab?.kind !== "terminal") return;
    if (tab.panes.length <= 1) {
      get().close(tabId);
      return;
    }
    const i = tab.panes.findIndex((p) => p.id === paneId);
    const panes = tab.panes.filter((p) => p.id !== paneId);
    set((s) => ({
      tabs: mapTab(s.tabs, tabId, (t) => ({
        ...t,
        panes,
        focused:
          t.focused === paneId
            ? panes[Math.min(Math.max(i, 0), panes.length - 1)].id
            : t.focused,
        broadcast: panes.length > 1 && t.broadcast,
      })),
    }));
  },

  focusPane: (tabId, paneId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (tab?.kind !== "terminal" || tab.focused === paneId) return;
    set((s) => ({
      tabs: mapTab(s.tabs, tabId, (t) => ({ ...t, focused: paneId })),
    }));
  },

  cyclePane: (step) => {
    const tab = activeTerminal();
    if (!tab || tab.panes.length < 2) return false;
    const i = tab.panes.findIndex((p) => p.id === tab.focused);
    const next = tab.panes[(i + step + tab.panes.length) % tab.panes.length];
    get().focusPane(tab.id, next.id);
    return true;
  },

  toggleBroadcast: () => {
    const tab = activeTerminal();
    if (!tab || tab.panes.length < 2) return;
    set((s) => ({
      tabs: mapTab(s.tabs, tab.id, (t) => ({ ...t, broadcast: !t.broadcast })),
    }));
  },

  setActive: (id) => set({ active: id }),
}));

useTabs.subscribe((s) => {
  if (useTerminalSettings.getState().restoreTabs) persist(s);
});
