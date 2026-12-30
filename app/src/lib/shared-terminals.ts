import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { create } from "zustand";
import { useMcp } from "@/lib/mcp";
import { activeTerminal } from "@/lib/tabs";
import { tr, trError } from "@/lib/i18n";

/** A command an agent offers in a terminal. */
export interface Suggestion {
  id: string;
  pane: string;
  agent: string;
  command: string;
  reason: string;
  risk: string | null;
}

interface SharedState {
  /** Panes agents can read. */
  panes: string[];
  /** By pane. */
  suggestions: Record<string, Suggestion>;
}

export const useSharedTerminals = create<SharedState>(() => ({
  panes: [],
  suggestions: {},
}));

/** How to read the text of each open pane. */
const readers = new Map<string, () => string>();

/** Lets agents read a pane once the user shares it; undo when it closes. */
export function registerPane(pane: string, read: () => string): () => void {
  readers.set(pane, read);
  return () => {
    readers.delete(pane);
    if (useSharedTerminals.getState().panes.includes(pane))
      void invoke("terminal_share", { pane, hostId: "", shared: false });
  };
}

const without = (all: Record<string, Suggestion>, id: string) =>
  Object.fromEntries(Object.entries(all).filter(([, s]) => s.id !== id));

export function initSharedTerminals(): () => void {
  if (!isTauri()) return () => {};
  let disposed = false;
  const unlisten: (() => void)[] = [];
  const on = <T>(event: string, fn: (payload: T) => void) =>
    listen<T>(event, (e) => fn(e.payload)).then((u) => {
      if (disposed) u();
      else unlisten.push(u);
    });
  const set = useSharedTerminals.setState;

  void on<string[]>("terminals://shared", (panes) =>
    set((s) => ({
      panes,
      suggestions: Object.fromEntries(
        Object.entries(s.suggestions).filter(([pane]) => panes.includes(pane)),
      ),
    })),
  ).then(() => invoke("terminals_reset"));
  void on<{ id: string; pane: string }>("terminals://read", ({ id, pane }) => {
    const text = readers.get(pane)?.();
    if (text !== undefined) void invoke("terminal_text", { id, text });
  });
  void on<Suggestion>("terminals://suggestion", (s) =>
    set((all) => ({ suggestions: { ...all.suggestions, [s.pane]: s } })),
  );
  void on<string>("terminals://suggestion-closed", (id) =>
    set((s) => ({ suggestions: without(s.suggestions, id) })),
  );

  return () => {
    disposed = true;
    unlisten.forEach((u) => u());
  };
}

export async function shareTerminal(
  pane: string,
  hostId: string,
  shared: boolean,
) {
  if (shared && !useMcp.getState().status?.running) {
    toast.info(tr("Turn on agent access first"));
    useMcp.getState().openConnect(true);
    return;
  }
  try {
    await invoke("terminal_share", { pane, hostId, shared });
  } catch (e) {
    toast.error(tr("Could not share the terminal"), {
      description: trError(e),
    });
    return;
  }
  if (shared)
    toast.success(tr("AI agents can see this terminal"), {
      description: tr(
        "Ask your agent, for example: “look at the error in my Termly terminal”.",
      ),
    });
}

/** Shares the focused terminal, or stops sharing it. */
export function toggleShare(): boolean {
  const tab = activeTerminal();
  const pane = tab?.panes.find((p) => p.id === tab.focused);
  if (!pane) return false;
  const shared = useSharedTerminals.getState().panes.includes(pane.id);
  void shareTerminal(pane.id, pane.hostId, !shared);
  return true;
}

export function answerSuggestion(s: Suggestion, inserted: boolean) {
  useSharedTerminals.setState((all) => ({
    suggestions: without(all.suggestions, s.id),
  }));
  void invoke("terminal_suggestion_answer", { id: s.id, inserted });
}
