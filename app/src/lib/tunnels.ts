import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { requireDesktop, useHosts, type Forward } from "@/lib/hosts";
import type { OpenFailure } from "@/lib/sessions";

/** A forward that is open now. */
export interface Tunnel extends Forward {
  hostId: string;
  /** Name of the AI agent that opened it; null for the user. */
  agent: string | null;
  /** When Termly closes an agent's tunnel, in Unix ms; null for the user's. */
  expires: number | null;
  /** Why the last client could not be served. */
  error: string | null;
}

/** Why a tunnel did not open. */
export type TunnelFailure =
  OpenFailure | { status: "port-busy"; port: number; free: number | null };

export type ForwardInput = Omit<Forward, "id"> & { id?: string };

interface TunnelsState {
  tunnels: Tunnel[];
  /** Host whose ports the dialog shows; null = all hosts; undefined = closed. */
  dialog: string | null | undefined;
  openDialog: (hostId: string | null) => void;
  closeDialog: () => void;
  init: () => () => void;
  refresh: () => Promise<void>;
}

export const useTunnels = create<TunnelsState>((set, get) => ({
  tunnels: [],
  dialog: undefined,
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: undefined }),

  init: () => {
    if (!isTauri()) return () => {};
    const refresh = () =>
      get()
        .refresh()
        .catch((e: unknown) => console.warn("tunnels not loaded", e));
    const unlisten = listen("tunnels://changed", () => void refresh());
    void refresh();
    return () => void unlisten.then((u) => u());
  },

  refresh: async () => {
    if (!isTauri()) return;
    set({ tunnels: await invoke<Tunnel[]>("tunnels_list") });
  },
}));

/** Resolves with null when the tunnel is open. */
export async function openTunnel(
  hostId: string,
  forwardId: string,
  approval?: { fingerprint: string; replace: boolean },
): Promise<TunnelFailure | null> {
  try {
    await invoke("tunnel_open", {
      hostId,
      forwardId,
      acceptFingerprint: approval?.fingerprint,
      replaceKey: approval?.replace ?? false,
    });
    return null;
  } catch (e) {
    if (e && typeof e === "object" && "status" in e) return e as TunnelFailure;
    return { status: "error", message: String(e) };
  }
}

export const closeTunnel = (id: string) => invoke("tunnel_close", { id });

/** Saves a forward and returns its id; an open one is closed. */
export async function saveForward(
  hostId: string,
  f: ForwardInput,
): Promise<string> {
  requireDesktop();
  const id = await invoke<string>("forward_save", { hostId, ...f });
  await useHosts.getState().load();
  return id;
}

export async function deleteForward(hostId: string, id: string) {
  requireDesktop();
  await invoke("forward_delete", { hostId, id });
  await useHosts.getState().load();
}

/** What programs on this computer connect to. */
export const localAddress = (f: Pick<Forward, "localPort">) =>
  `127.0.0.1:${f.localPort}`;

export function targetAddress(f: Pick<Forward, "target">): string {
  if (!f.target) return "SOCKS5";
  const { host, port } = f.target;
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}
