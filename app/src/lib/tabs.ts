import { create } from "zustand";
import type { TextFile } from "@/lib/editor";
import type { Side } from "@/lib/files";
import type { Host } from "@/lib/hosts";
import { useTerminalSettings } from "@/lib/terminal-settings";
import { tr } from "@/lib/i18n";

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

/** A text file open in the editor. */
export interface EditorTab {
  id: string;
  kind: "editor";
  side: Side;
  /** Host and SFTP session of a remote file; null for a local one. */
  hostId: string | null;
  sftpId: string | null;
  /** The host's name. */
  title: string;
  /** File name shown on the tab. */
  name: string;
  path: string;
  /** The content as it was opened. */
  file: TextFile;
}

export type Tab =
  | { id: "welcome"; kind: "welcome" }
  | { id: "whats-new"; kind: "whats-new" }
  | { id: "health"; kind: "health" }
  | TerminalTab
  | FilesTab
  | EditorTab;

export const MAX_PANES = 4;

interface TabsState {
  tabs: Tab[];
  active: string;
  openTerminal: (host: Host) => void;
  /** Opens a file manager tab for `host`. */
  openFiles: (host: Host) => void;
  /** Opens a file that was read, or switches to its tab. */
  openEditor: (tab: Omit<EditorTab, "id" | "kind">) => void;
  /** Opens the "What's new" tab, or switches to it. */
  openWhatsNew: () => void;
  /** Opens the health of all hosts, or switches to it. */
  openHealth: () => void;
  /** Adds a pane to the active tab: `host`, or the focused pane's host. */
  split: (dir: SplitDir, host?: Host) => void;
  /** Closes a tab, after asking when it has unsaved changes. */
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
  if (tab.kind === "welcome") return tr("Welcome");
  if (tab.kind === "whats-new") return tr("What's new");
  if (tab.kind === "health") return tr("Server health");
  if (tab.kind === "files") return tr("{name} · Files", { name: tab.title });
  if (tab.kind === "editor") return tab.name;
  const first = tab.panes[0]?.title ?? "Terminal";
  return tab.panes.length > 1 ? `${first} +${tab.panes.length - 1}` : first;
}

let closeGuard: (tab: Tab) => Promise<boolean> = () => Promise.resolve(true);

/** Sets who decides whether a tab may close. */
export const setCloseGuard = (guard: typeof closeGuard) => {
  closeGuard = guard;
};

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

  openEditor: (file) => {
    const open = findEditor(file.side, file.hostId, file.path);
    if (open) {
      set({ active: open.id });
      return;
    }
    const tab: EditorTab = {
      ...file,
      id: crypto.randomUUID(),
      kind: "editor",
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

  openHealth: () => {
    set((s) => ({
      tabs: s.tabs.some((t) => t.id === "health")
        ? s.tabs
        : [...s.tabs, { id: "health", kind: "health" }],
      active: "health",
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
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab || id === "welcome") return;
    if (tab.kind === "editor") {
      void closeGuard(tab).then((ok) => ok && remove(id));
    } else remove(id);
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

/** Removes a tab and moves to its neighbour. */
function remove(id: string) {
  const { tabs, active } = useTabs.getState();
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const next = tabs.filter((t) => t.id !== id);
  const neighbour = next[Math.min(i, next.length - 1)] ?? welcome;
  useTabs.setState({
    tabs: next.length ? next : [welcome],
    active: active === id ? neighbour.id : active,
  });
}

/** The editor tab showing a file, if it is open. */
export const findEditor = (side: Side, hostId: string | null, path: string) =>
  useTabs
    .getState()
    .tabs.find(
      (t) =>
        t.kind === "editor" &&
        t.side === side &&
        t.hostId === hostId &&
        t.path === path,
    );

useTabs.subscribe((s) => {
  if (useTerminalSettings.getState().restoreTabs) persist(s);
});
