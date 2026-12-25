import { toast } from "sonner";
import { create } from "zustand";
import { sendToPanes } from "@/lib/sessions";
import { activeTerminal, useTabs } from "@/lib/tabs";
import { tr } from "@/lib/i18n";

export interface Snippet {
  id: string;
  name: string;
  command: string;
  /** Press Enter after typing it. */
  run: boolean;
}

/** Where a snippet goes: the focused pane, every pane of the tab, or every terminal. */
export type SnippetTarget = "pane" | "tab" | "all";

const KEY = "termly.snippets";

function load(): Snippet[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (s): s is Snippet =>
          !!s &&
          typeof s === "object" &&
          typeof (s as Snippet).id === "string" &&
          typeof (s as Snippet).name === "string" &&
          typeof (s as Snippet).command === "string",
      )
      .map((s) => ({ ...s, run: s.run !== false }));
  } catch {
    return [];
  }
}

interface SnippetsState {
  snippets: Snippet[];
  save: (snippet: Omit<Snippet, "id"> & { id?: string }) => void;
  remove: (id: string) => void;
  dialogOpen: boolean;
  openDialog: (open: boolean) => void;
}

export const useSnippets = create<SnippetsState>((set) => ({
  snippets: load(),
  save: (s) =>
    set((st) => {
      const snippet: Snippet = {
        id: s.id ?? crypto.randomUUID(),
        name: s.name.trim(),
        command: s.command,
        run: s.run,
      };
      const exists = st.snippets.some((x) => x.id === snippet.id);
      return {
        snippets: exists
          ? st.snippets.map((x) => (x.id === snippet.id ? snippet : x))
          : [...st.snippets, snippet],
      };
    }),
  remove: (id) =>
    set((st) => ({ snippets: st.snippets.filter((s) => s.id !== id) })),
  dialogOpen: false,
  openDialog: (dialogOpen) => set({ dialogOpen }),
}));

useSnippets.subscribe((s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s.snippets));
  } catch {
    // Snippets stay for this run.
  }
});

/** Text sent to the shell: line breaks become Enter, plus Enter if `run`. */
export function snippetText(s: Snippet): string {
  const body = s.command.replace(/\r?\n/g, "\r");
  return s.run && !body.endsWith("\r") ? `${body}\r` : body;
}

function panesFor(target: SnippetTarget): string[] {
  if (target === "all") {
    return useTabs
      .getState()
      .tabs.flatMap((t) => (t.kind === "terminal" ? t.panes : []))
      .map((p) => p.id);
  }
  const tab = activeTerminal();
  if (!tab) return [];
  if (target === "tab" || tab.broadcast) return tab.panes.map((p) => p.id);
  return [tab.focused];
}

export function runSnippet(s: Snippet, target: SnippetTarget = "pane") {
  const sent = sendToPanes(panesFor(target), snippetText(s));
  if (sent === 0) {
    toast.error(tr("No connected terminal to send it to"), {
      description: tr("Open a terminal first."),
    });
  } else if (sent > 1) {
    toast.success(
      tr('Sent "{name}" to {n} terminals', { name: s.name, n: sent }),
    );
  }
}
