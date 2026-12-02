import { Channel, invoke } from "@tauri-apps/api/core";
import type { TestOutcome } from "@/lib/hosts";

export type SessionStatus = { kind: "closed"; exitStatus: number | null };

export interface Opened {
  sessionId: string;
  authMethod: string;
}

/** Failure outcomes of opening a session (never `ok`). */
export type OpenFailure = Exclude<TestOutcome, { status: "ok" }>;

export async function openSession(opts: {
  hostId: string;
  cols: number;
  rows: number;
  acceptFingerprint?: string;
  /** The accepted key replaces a changed one. */
  replaceKey?: boolean;
  onData: (bytes: Uint8Array) => void;
  onStatus: (status: SessionStatus) => void;
}): Promise<Opened> {
  const onData = new Channel<ArrayBuffer>();
  onData.onmessage = (buf) => opts.onData(new Uint8Array(buf));
  const onStatus = new Channel<SessionStatus>();
  onStatus.onmessage = opts.onStatus;
  try {
    return await invoke<Opened>("session_open", {
      input: {
        hostId: opts.hostId,
        cols: opts.cols,
        rows: opts.rows,
        acceptFingerprint: opts.acceptFingerprint,
        replaceKey: opts.replaceKey ?? false,
      },
      onData,
      onStatus,
    });
  } catch (e) {
    throw toFailure(e);
  }
}

function toFailure(e: unknown): OpenFailure {
  if (e && typeof e === "object" && "status" in e) return e as OpenFailure;
  return { status: "error", message: String(e) };
}

const pending = new Map<string, string>();
const sending = new Set<string>();

/**
 * Queues input for a session. One write is in flight per session, so
 * keystrokes keep their order; input typed meanwhile is sent as one batch.
 */
export function writeSession(id: string, data: string) {
  pending.set(id, (pending.get(id) ?? "") + data);
  if (!sending.has(id)) void flush(id);
}

async function flush(id: string) {
  sending.add(id);
  try {
    for (let data = pending.get(id); data; data = pending.get(id)) {
      pending.delete(id);
      await invoke("session_write", { id, data }).catch(() => {});
    }
  } finally {
    sending.delete(id);
  }
}

export const resizeSession = (id: string, cols: number, rows: number) =>
  invoke("session_resize", { id, cols, rows });

export const closeSession = (id: string) => invoke("session_close", { id });

/** Pane id → its open session, for broadcast and snippets. */
const paneSessions = new Map<string, string>();

export function bindPane(paneId: string, sessionId: string | null) {
  if (sessionId) paneSessions.set(paneId, sessionId);
  else paneSessions.delete(paneId);
}

/** Types `data` into each pane that has an open session; returns how many. */
export function sendToPanes(paneIds: string[], data: string): number {
  let sent = 0;
  for (const paneId of paneIds) {
    const id = paneSessions.get(paneId);
    if (id) {
      writeSession(id, data);
      sent++;
    }
  }
  return sent;
}
