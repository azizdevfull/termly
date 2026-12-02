import { create } from "zustand";
import type { Host } from "@/lib/hosts";

export type Tab =
  | { id: "welcome"; kind: "welcome"; title: string }
  | { id: string; kind: "terminal"; title: string; hostId: string };

interface TabsState {
  tabs: Tab[];
  active: string;
  openTerminal: (host: Host) => void;
  close: (id: string) => void;
  setActive: (id: string) => void;
}

const welcome: Tab = { id: "welcome", kind: "welcome", title: "Welcome" };

export const useTabs = create<TabsState>((set, get) => ({
  tabs: [welcome],
  active: "welcome",

  openTerminal: (host) => {
    const id = crypto.randomUUID();
    const tab: Tab = {
      id,
      kind: "terminal",
      title: host.alias,
      hostId: host.id,
    };
    set((s) => ({ tabs: [...s.tabs, tab], active: id }));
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

  setActive: (id) => set({ active: id }),
}));
