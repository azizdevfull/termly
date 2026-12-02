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

export const writeSession = (id: string, data: string) =>
  invoke("session_write", { id, data });

export const resizeSession = (id: string, cols: number, rows: number) =>
  invoke("session_resize", { id, cols, rows });

export const closeSession = (id: string) => invoke("session_close", { id });
