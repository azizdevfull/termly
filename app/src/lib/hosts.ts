import { invoke, isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";
import { tr } from "@/lib/i18n";

export type PermissionLevel = "read-only" | "ask" | "auto";

/** Where sudo gets its password when an agent runs something as root. */
export type SudoMode = "no-password" | "login-password" | "password";

export type AuthMethod =
  | { kind: "password" }
  | { kind: "private-key"; path: string }
  | { kind: "agent" };

/** A saved port forward. */
export interface Forward {
  id: string;
  name: string;
  localPort: number;
  /** Where it leads, as the server sees it; null for a SOCKS5 proxy. */
  target: { host: string; port: number } | null;
}

export interface Host {
  id: string;
  alias: string;
  address: string;
  port: number;
  user: string;
  auth: AuthMethod;
  tags: string[];
  permission: PermissionLevel;
  /** Folder in the host list; absent at the top level. */
  folder?: string | null;
  /** Id of the saved host to connect through first. */
  jump?: string | null;
  sudo?: SudoMode;
  /** Absent when there are none. */
  forwards?: Forward[];
  hasPassword: boolean;
  hasPassphrase: boolean;
  hasSudoPassword: boolean;
}

export interface HostInput {
  id?: string;
  alias: string;
  address: string;
  port: number;
  user: string;
  auth: AuthMethod;
  tags: string[];
  permission: PermissionLevel;
  folder?: string | null;
  jump?: string | null;
  /** Omitted keeps the stored password. */
  password?: string;
  /** Omitted keeps the stored passphrase; "" removes it. */
  passphrase?: string;
  sudo: SudoMode;
  /** For sudo "password": omitted keeps the stored one. */
  sudoPassword?: string;
}

export interface ImportResult {
  added: number;
  existing: string[];
  invalid: string[];
  path: string;
}

export type TestOutcome =
  | {
      status: "ok";
      latencyMs: number;
      authMethod: string;
      server: string | null;
    }
  | {
      status: "unknown-host-key";
      fingerprint: string;
      algorithm: string;
      /** Set when the key belongs to a jump host. */
      via?: string;
    }
  | {
      status: "host-key-changed";
      fingerprint: string;
      algorithm: string;
      via?: string;
    }
  | { status: "auth-failed"; tried: string[] }
  | { status: "error"; message: string };

export interface TestInput {
  id?: string;
  address: string;
  port: number;
  user: string;
  auth: AuthMethod;
  password?: string;
  passphrase?: string;
  acceptFingerprint?: string;
  /** The accepted key replaces a changed one. */
  replaceKey?: boolean;
  jump?: string | null;
}

export async function testHost(input: TestInput): Promise<TestOutcome> {
  requireDesktop();
  return invoke<TestOutcome>("host_test", { input });
}

interface HostsState {
  hosts: Host[];
  loaded: boolean;
  /** Host being edited in the dialog; `null` = new host; `undefined` = closed. */
  editing: Host | null | undefined;
  /** Run a connection test as soon as the editor opens. */
  autoTest: boolean;
  load: () => Promise<void>;
  save: (input: HostInput) => Promise<Host>;
  remove: (id: string) => Promise<void>;
  importSshConfig: () => Promise<ImportResult>;
  openEditor: (host: Host | null, autoTest?: boolean) => void;
  /** Opens the editor for a new host inside `folder`. */
  newHostIn: (folder: string | null) => void;
  /** Folder preset for a new host. */
  draftFolder: string | null;
  move: (ids: string[], folder: string | null) => Promise<void>;
  closeEditor: () => void;
}

export function requireDesktop() {
  if (!isTauri()) throw new Error("Hosts are available in the desktop app.");
}

export const useHosts = create<HostsState>((set, get) => ({
  hosts: [],
  loaded: false,
  editing: undefined,
  autoTest: false,

  load: async () => {
    if (!isTauri()) return set({ loaded: true });
    set({ hosts: await invoke<Host[]>("hosts_list"), loaded: true });
  },

  save: async (input) => {
    requireDesktop();
    const host = await invoke<Host>("host_save", { input });
    await get().load();
    return host;
  },

  remove: async (id) => {
    requireDesktop();
    await invoke("host_delete", { id });
    await get().load();
  },

  importSshConfig: async () => {
    requireDesktop();
    const result = await invoke<ImportResult>("ssh_config_import");
    await get().load();
    return result;
  },

  openEditor: (host, autoTest = false) =>
    set({ editing: host, autoTest, draftFolder: null }),
  newHostIn: (folder) =>
    set({ editing: null, autoTest: false, draftFolder: folder }),
  draftFolder: null,

  move: async (ids, folder) => {
    requireDesktop();
    await invoke("hosts_move", { ids, folder });
    await get().load();
  },
  closeEditor: () => set({ editing: undefined, autoTest: false }),
}));

export function authLabel(auth: AuthMethod): string {
  switch (auth.kind) {
    case "password":
      return tr("password");
    case "private-key":
      return tr("key");
    case "agent":
      return tr("agent");
  }
}
