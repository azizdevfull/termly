import { Channel, invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type { OpenFailure } from "@/lib/sessions";
import { dateLocale, tr } from "@/lib/i18n";

export interface Entry {
  name: string;
  kind: "dir" | "file" | "other";
  /** A symlink; `kind` is what it points at. */
  link: boolean;
  size: number;
  /** Seconds since the Unix epoch. */
  modified: number | null;
  mode: number | null;
}

export interface Listing {
  path: string;
  parent: string | null;
  entries: Entry[];
}

export type Side = "local" | "remote";

// ---- Remote (SFTP) ---------------------------------------------------------

export async function openSftp(opts: {
  hostId: string;
  acceptFingerprint?: string;
  replaceKey?: boolean;
}): Promise<{ sftpId: string; home: string }> {
  try {
    const opened = await invoke<{ sftpId: string; home: string }>("sftp_open", {
      input: {
        hostId: opts.hostId,
        acceptFingerprint: opts.acceptFingerprint,
        replaceKey: opts.replaceKey ?? false,
      },
    });
    holdSftp(opened.sftpId);
    return opened;
  } catch (e) {
    if (e && typeof e === "object" && "status" in e) throw e as OpenFailure;
    throw { status: "error", message: String(e) } satisfies OpenFailure;
  }
}

/** How many tabs use each session; one may outlive the tab that opened it. */
const users = new Map<string, number>();

/** Adds a user to a session; pair it with `closeSftp`. */
export const holdSftp = (id: string) =>
  void users.set(id, (users.get(id) ?? 0) + 1);

/** Closes the session once its last user is done with it. */
export async function closeSftp(id: string): Promise<void> {
  const left = (users.get(id) ?? 1) - 1;
  if (left > 0) {
    users.set(id, left);
    return;
  }
  users.delete(id);
  await invoke("sftp_close", { id });
}

/** The connection behind an SFTP session is gone; reconnecting helps. */
export const isLost = (e: unknown) =>
  /connection was (lost|closed)/i.test(String(e));

/** File operations on one side of the file manager. */
export interface FileOps {
  list: (path: string | null) => Promise<Listing>;
  mkdir: (dir: string, name: string) => Promise<void>;
  rename: (dir: string, from: string, to: string) => Promise<void>;
  remove: (dir: string, names: string[]) => Promise<void>;
}

export const remoteOps = (id: string): FileOps => ({
  list: (path) => invoke("sftp_list", { id, path: path ?? "." }),
  mkdir: (dir, name) => invoke("sftp_mkdir", { id, dir, name }),
  rename: (dir, from, to) => invoke("sftp_rename", { id, dir, from, to }),
  remove: (dir, names) => invoke("sftp_remove", { id, dir, names }),
});

export const localOps: FileOps = {
  list: (path) => invoke("local_list", { path }),
  mkdir: (dir, name) => invoke("local_mkdir", { dir, name }),
  rename: (dir, from, to) => invoke("local_rename", { dir, from, to }),
  remove: (dir, names) => invoke("local_remove", { dir, names }),
};

// ---- Transfers -------------------------------------------------------------

type TransferEvent =
  | { kind: "progress"; done: number; total: number; current: string }
  | { kind: "done"; bytes: number }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string };

export interface Transfer {
  id: string;
  /** The file manager tab it belongs to. */
  tabId: string;
  direction: "upload" | "download";
  /** What is copied, for the list: one name or "3 items". */
  label: string;
  /** Folder the items go into. */
  to: string;
  state: "running" | "done" | "cancelled" | "failed";
  done: number;
  total: number;
  current: string;
  error?: string;
  startedAt: number;
  endedAt?: number;
}

interface TransfersState {
  transfers: Transfer[];
  clearFinished: (tabId: string) => void;
}

export const useTransfers = create<TransfersState>((set) => ({
  transfers: [],
  clearFinished: (tabId) =>
    set((s) => ({
      transfers: s.transfers.filter(
        (t) => t.tabId !== tabId || t.state === "running",
      ),
    })),
}));

function patch(id: string, p: Partial<Transfer>) {
  useTransfers.setState((s) => ({
    transfers: s.transfers.map((t) => (t.id === id ? { ...t, ...p } : t)),
  }));
}

/**
 * Copies `names` between the two folders. Resolves when the copy ends,
 * with its final state and error; progress shows in `useTransfers`.
 */
export async function startTransfer(opts: {
  tabId: string;
  sftpId: string;
  direction: "upload" | "download";
  localDir: string;
  remoteDir: string;
  names: string[];
}): Promise<{ state: Transfer["state"]; error?: string }> {
  const onEvent = new Channel<TransferEvent>();
  let id = "";
  const early: TransferEvent[] = [];
  let finish: (end: {
    state: Transfer["state"];
    error?: string;
  }) => void = () => {};
  const ended = new Promise<{ state: Transfer["state"]; error?: string }>(
    (r) => (finish = r),
  );

  const apply = (e: TransferEvent) => {
    if (e.kind === "progress")
      patch(id, { done: e.done, total: e.total, current: e.current });
    else {
      const endedAt = Date.now();
      if (e.kind === "done")
        patch(id, { state: "done", done: e.bytes, endedAt });
      else if (e.kind === "cancelled")
        patch(id, { state: "cancelled", endedAt });
      else patch(id, { state: "failed", error: e.message, endedAt });
      finish(
        e.kind === "failed"
          ? { state: "failed", error: e.message }
          : { state: e.kind },
      );
    }
  };
  // Events may arrive before `transfer_start` returns the id.
  onEvent.onmessage = (e) => (id ? apply(e) : early.push(e));

  id = await invoke<string>("transfer_start", {
    input: {
      sftpId: opts.sftpId,
      direction: opts.direction,
      localDir: opts.localDir,
      remoteDir: opts.remoteDir,
      names: opts.names,
    },
    onEvent,
  });
  useTransfers.setState((s) => ({
    transfers: [
      ...s.transfers,
      {
        id,
        tabId: opts.tabId,
        direction: opts.direction,
        label:
          opts.names.length === 1
            ? opts.names[0]
            : tr("{n} items", { n: opts.names.length }),
        to: opts.direction === "upload" ? opts.remoteDir : opts.localDir,
        state: "running",
        done: 0,
        total: 0,
        current: "",
        startedAt: Date.now(),
      },
    ],
  }));
  early.splice(0).forEach(apply);
  return ended;
}

export const cancelTransfer = (id: string) => invoke("transfer_cancel", { id });

// ---- Formatting ------------------------------------------------------------

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function formatDate(secs: number | null): string {
  if (secs === null) return "";
  const d = new Date(secs * 1000);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(dateLocale(), {
    month: "short",
    day: "numeric",
    ...(sameYear
      ? { hour: "2-digit", minute: "2-digit" }
      : { year: "numeric" }),
  });
}

/** `rwxr-xr-x` from mode bits. */
export function formatMode(mode: number | null): string {
  if (mode === null) return "";
  const bits = "rwxrwxrwx";
  return [...bits].map((c, i) => (mode & (1 << (8 - i)) ? c : "-")).join("");
}
