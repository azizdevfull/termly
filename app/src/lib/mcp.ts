import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { tr, type TextKey } from "@/lib/i18n";

export interface AgentToken {
  id: string;
  name: string;
  token: string;
  enabled: boolean;
  created: number;
}

export type RuleAction = "allow" | "ask" | "deny";
export type RuleScope =
  { kind: "all" } | { kind: "host"; id: string } | { kind: "tag"; tag: string };

export interface UserRule {
  id: string;
  scope: RuleScope;
  pattern: string;
  action: RuleAction;
  /** From "Always allow": this exact command, `*` included as it is. */
  exact?: boolean;
}

/** An "Allow for 1 hour" answer that still holds. */
export interface Grant {
  id: string;
  agentId: string;
  hostId: string;
  command: string;
  expires: number;
}

export type Remember = "hour" | "always";

export interface McpStatus {
  enabled: boolean;
  running: boolean;
  url: string;
  agents: AgentToken[];
  rules: UserRule[];
  grants: Grant[];
  error: string | null;
  notice: string | null;
  exePath: string;
}

export type ActivityStatus =
  "running" | "waiting-approval" | "done" | "failed" | "denied";

export interface Activity {
  id: string;
  ts: number;
  agent: string;
  agentId?: string;
  host: string | null;
  tool: string;
  detail: string;
  reason: string | null;
  status: ActivityStatus;
  decidedBy: string | null;
  edited: boolean;
  exitStatus: number | null;
  durationMs: number | null;
  output: string | null;
  error: string | null;
  /** Values hidden from the agent. Missing in entries of older versions. */
  redacted?: number;
  /** Set when the change can be taken back. */
  undo?: { path: string; backup: string | null } | null;
  /** What `write_file` changed. Missing in entries of older versions. */
  change?: FileChange | null;
}

export interface FileChange {
  path: string;
  /** The changed part before; null for a new file or when it is unknown. */
  old: string | null;
  new: string;
  line: number;
  /** False when the previous content is unknown. */
  compared: boolean;
  /** There is more than what is shown. */
  cut: boolean;
}

export interface FileVersion {
  sha256: string;
  bytes: number;
  /** The start of the file; null for a binary one. */
  text: string | null;
}

export interface UndoPreview {
  path: string;
  /** null: there is no file. */
  current: FileVersion | null;
  previous: FileVersion | null;
  changedSince: boolean;
}

export interface WriteDiff {
  path: string;
  old: string | null;
  new: string;
  oldTruncated: boolean;
}

export interface PlanStep {
  tool: string;
  hostAlias: string;
  command: string;
  risk: string | null;
  write: WriteDiff | null;
  asRoot: boolean;
}

export interface ApprovalRequest {
  id: string;
  agent: string;
  agentId: string;
  hostId: string;
  hostAlias: string;
  tool: string;
  reason: string | null;
  command: string;
  editable: boolean;
  risk: string | null;
  write: WriteDiff | null;
  upload: {
    path: string;
    /** File on this computer; null when the agent sent the bytes. */
    source: string | null;
    bytes: number;
    sha256: string;
    mode: string | null;
  } | null;
  /** A file the agent wants copied to this computer. */
  download: { path: string; destination: string; bytes: number } | null;
  readPath: string | null;
  /** Runs as root through sudo. */
  asRoot?: boolean;
  /** The same command may be allowed for later, too. */
  rememberable: boolean;
  /** For a plan: what runs, in order. */
  steps: PlanStep[];
}

const HISTORY = 500;

interface McpState {
  status: McpStatus | null;
  activity: Activity[];
  approvals: ApprovalRequest[];
  panelOpen: boolean;
  connectOpen: boolean;
  init: () => () => void;
  refresh: () => Promise<void>;
  setEnabled: (on: boolean) => Promise<void>;
  kill: () => Promise<void>;
  addAgent: (name: string) => Promise<AgentToken | undefined>;
  updateAgent: (
    id: string,
    patch: { name?: string; enabled?: boolean },
  ) => Promise<void>;
  rotateAgent: (id: string) => Promise<void>;
  removeAgent: (id: string) => Promise<void>;
  setRules: (rules: UserRule[]) => Promise<void>;
  revokeGrant: (id: string) => Promise<void>;
  respond: (id: string, approved: boolean, command?: string) => Promise<void>;
  /** Approves and allows the same command for later. */
  approveAndRemember: (id: string, remember: Remember) => Promise<void>;
  togglePanel: (open?: boolean) => void;
  openConnect: (open: boolean) => void;
}

/** Keeps one row per call id, newest last. */
function upsert(list: Activity[], entry: Activity): Activity[] {
  const i = list.findIndex((a) => a.id === entry.id);
  if (i >= 0) {
    const next = list.slice();
    next[i] = entry;
    return next;
  }
  return [...list, entry].slice(-HISTORY);
}

export const useMcp = create<McpState>((set, get) => ({
  status: null,
  activity: [],
  approvals: [],
  panelOpen: false,
  connectOpen: false,

  init: () => {
    if (!isTauri()) return () => {};
    let disposed = false;
    const unlisten: (() => void)[] = [];
    const on = <T>(event: string, fn: (payload: T) => void) =>
      void listen<T>(event, (e) => fn(e.payload)).then((u) =>
        disposed ? u() : unlisten.push(u),
      );

    on<Activity>("mcp://activity", (a) =>
      set((s) => ({ activity: upsert(s.activity, a) })),
    );
    on<ApprovalRequest>("mcp://approval", (r) =>
      set((s) => ({ approvals: [...s.approvals, r] })),
    );
    on<string>("mcp://approval-closed", (id) =>
      set((s) => ({ approvals: s.approvals.filter((a) => a.id !== id) })),
    );
    on<null>("mcp://status", () => void get().refresh());

    void get().refresh();
    void invoke<Activity[]>("mcp_activity", { limit: HISTORY })
      .then((history) =>
        set((s) => ({
          // Live entries that arrived meanwhile win over the log.
          activity: [
            ...history.filter((h) => !s.activity.some((a) => a.id === h.id)),
            ...s.activity,
          ].slice(-HISTORY),
        })),
      )
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten.forEach((u) => u());
    };
  },

  refresh: async () => {
    if (!isTauri()) return;
    set({ status: await invoke<McpStatus>("mcp_status") });
  },

  setEnabled: async (enabled) => {
    set({ status: await invoke<McpStatus>("mcp_set_enabled", { enabled }) });
  },

  kill: async () => {
    set({ status: await invoke<McpStatus>("mcp_kill") });
  },

  addAgent: async (name) => {
    const before = new Set(get().status?.agents.map((a) => a.id));
    const status = await invoke<McpStatus>("mcp_agent_add", { name });
    set({ status });
    return status.agents.find((a) => !before.has(a.id));
  },

  updateAgent: async (id, patch) => {
    set({
      status: await invoke<McpStatus>("mcp_agent_update", { id, ...patch }),
    });
  },

  rotateAgent: async (id) => {
    set({ status: await invoke<McpStatus>("mcp_agent_rotate", { id }) });
  },

  removeAgent: async (id) => {
    set({ status: await invoke<McpStatus>("mcp_agent_remove", { id }) });
  },

  setRules: async (rules) => {
    set({ status: await invoke<McpStatus>("mcp_rules_set", { rules }) });
  },

  respond: async (id, approved, command) => {
    set((s) => ({ approvals: s.approvals.filter((a) => a.id !== id) }));
    await invoke("mcp_approval_respond", { id, approved, command });
  },

  // The request stays on screen until the backend took the answer, so it can
  // still be approved once if the rule could not be saved.
  approveAndRemember: async (id, remember) => {
    await invoke("mcp_approval_respond", { id, approved: true, remember });
  },

  revokeGrant: async (id) => {
    set({ status: await invoke<McpStatus>("mcp_grant_revoke", { id }) });
  },

  togglePanel: (open) => set((s) => ({ panelOpen: open ?? !s.panelOpen })),
  openConnect: (connectOpen) => set({ connectOpen }),
}));

export const TOOL_LABELS: Record<string, TextKey> = {
  system_overview: "System overview",
  disk_usage: "Disk usage",
  processes: "Processes",
  service_status: "Service status",
  read_logs: "Read logs",
  network: "Network",
  http_check: "HTTP check",
  docker_ps: "Docker containers",
  docker_logs: "Docker logs",
  read_file: "Read file",
  run_command: "Run command",
  write_file: "Write file",
  upload_file: "Upload file",
  restart_service: "Restart service",
  docker_restart: "Restart container",
  open_tunnel: "Open a tunnel",
  close_tunnel: "Close a tunnel",
  run_plan: "Run a plan",
  undo: "Undo",
  download_file: "Download file",
  delete_backups: "Delete old copies",
  read_terminal: "Read terminal",
  suggest_command: "Suggest a command",
};

export const toolLabel = (t: string) =>
  t in TOOL_LABELS ? tr(TOOL_LABELS[t]) : t;
