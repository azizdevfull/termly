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
}

export interface McpStatus {
  enabled: boolean;
  running: boolean;
  url: string;
  agents: AgentToken[];
  rules: UserRule[];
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
  write: {
    path: string;
    old: string | null;
    new: string;
    oldTruncated: boolean;
  } | null;
  upload: {
    path: string;
    /** File on this computer; null when the agent sent the bytes. */
    source: string | null;
    bytes: number;
    sha256: string;
    mode: string | null;
  } | null;
  readPath: string | null;
  /** Runs as root through sudo. */
  asRoot?: boolean;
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
  respond: (id: string, approved: boolean, command?: string) => Promise<void>;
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
};

export const toolLabel = (t: string) =>
  t in TOOL_LABELS ? tr(TOOL_LABELS[t]) : t;
