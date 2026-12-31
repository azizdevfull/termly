import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { requireDesktop, useHosts, type TestOutcome } from "@/lib/hosts";

export interface Usage {
  /** Bytes. */
  used: number;
  total: number;
}

export interface Disk extends Usage {
  mount: string;
}

/** What a host answered; null where the server cannot tell. */
export interface Health {
  /** Percent of all CPUs. */
  cpu: number | null;
  cpus: number | null;
  load: [number, number, number] | null;
  uptimeSecs: number | null;
  memory: Usage | null;
  disks: Disk[];
  failedUnits: string[] | null;
}

export type HealthFailure = Exclude<TestOutcome, { status: "ok" }>;

export interface HostHealth {
  /** The last answer, kept when a later check fails. */
  health?: Health;
  /** When it was read, in Unix ms. */
  at?: number;
  /** When the failed services were last asked for. */
  unitsAt?: number;
  /** Why the last check failed. */
  error?: HealthFailure;
}

/** How often hosts with an open connection are read. */
const LIVE_MS = 30_000;
/** Failed services change rarely and asking costs more. */
const UNITS_MS = 5 * 60_000;
/** Hosts read at once by "Refresh all". */
const PARALLEL = 3;

const KEY = "termly.health";

interface HealthState {
  /** By host id. */
  results: Record<string, HostHealth>;
  busy: ReadonlySet<string>;
  /** Hosts that update by themselves over a connection that is open. */
  live: ReadonlySet<string>;
  refreshingAll: boolean;
  /** Reads one host, logging in when nothing is connected to it. */
  refresh: (hostId: string) => Promise<void>;
  refreshAll: () => Promise<void>;
  stopRefreshAll: () => void;
}

function saved(): Record<string, HostHealth> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return value && typeof value === "object"
      ? (value as Record<string, HostHealth>)
      : {};
  } catch {
    return {};
  }
}

let stopAll = false;

export const useHealth = create<HealthState>((set, get) => ({
  results: saved(),
  busy: new Set(),
  live: new Set(),
  refreshingAll: false,

  refresh: async (hostId) => {
    requireDesktop();
    await check(hostId, true);
  },

  refreshAll: async () => {
    requireDesktop();
    if (get().refreshingAll) return;
    stopAll = false;
    set({ refreshingAll: true });
    const queue = useHosts.getState().hosts.map((h) => h.id);
    const worker = async () => {
      for (let id = queue.shift(); id && !stopAll; id = queue.shift()) {
        const error = await check(id, true);
        // Do not ask for Touch ID again for every host that is left.
        if (
          error?.status === "error" &&
          error.message.includes("you cancelled the confirmation")
        )
          stopAll = true;
      }
    };
    try {
      await Promise.all(Array.from({ length: PARALLEL }, worker));
    } finally {
      set({ refreshingAll: false });
    }
  },

  stopRefreshAll: () => {
    stopAll = true;
  },
}));

function setBusy(hostId: string, on: boolean) {
  const busy = new Set(useHealth.getState().busy);
  if (on) busy.add(hostId);
  else busy.delete(hostId);
  useHealth.setState({ busy });
}

/** Reads a host unless that is already happening; resolves with the failure. */
async function check(
  hostId: string,
  connect: boolean,
): Promise<HealthFailure | undefined> {
  const { busy, results } = useHealth.getState();
  if (busy.has(hostId)) return;
  const last = results[hostId];
  const at = Date.now();
  const units = connect || at - (last?.unitsAt ?? 0) >= UNITS_MS;
  setBusy(hostId, true);
  try {
    const health = await invoke<Health | null>("host_health", {
      hostId,
      units,
      connect,
    });
    // Null: the connection it was to use has closed.
    if (!health) return;
    if (!units) health.failedUnits = last?.health?.failedUnits ?? null;
    store(hostId, { health, at, unitsAt: units ? at : last?.unitsAt });
  } catch (e) {
    const error: HealthFailure =
      e && typeof e === "object" && "status" in e
        ? (e as HealthFailure)
        : { status: "error", message: String(e) };
    store(hostId, { ...last, error });
    return error;
  } finally {
    setBusy(hostId, false);
  }
}

function store(hostId: string, result: HostHealth) {
  const { hosts, loaded } = useHosts.getState();
  const results = { ...useHealth.getState().results, [hostId]: result };
  // Forget hosts that were deleted.
  if (loaded)
    for (const id of Object.keys(results))
      if (!hosts.some((h) => h.id === id)) delete results[id];
  useHealth.setState({ results });
  try {
    localStorage.setItem(KEY, JSON.stringify(results));
  } catch {
    // The page still works; it only starts empty next time.
  }
}

/** Reads the hosts that are connected anyway. Never opens a connection. */
async function tick() {
  if (document.visibilityState !== "visible") return;
  const connected = await invoke<string[]>("health_connected");
  useHealth.setState({ live: new Set(connected) });
  const { results } = useHealth.getState();
  for (const id of connected) {
    const last = results[id];
    // After a failure only the user tries again.
    if (last?.error) continue;
    if (Date.now() - (last?.at ?? 0) >= LIVE_MS - 1000) await check(id, false);
  }
}

/** Keeps connected hosts current until the returned function is called. */
export function watchHealth(): () => void {
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    void tick()
      .catch((e: unknown) => console.warn("health not updated", e))
      .finally(() => {
        running = false;
      });
  };
  run();
  const timer = setInterval(run, LIVE_MS);
  document.addEventListener("visibilitychange", run);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", run);
    useHealth.setState({ live: new Set() });
  };
}

// ---- Levels ----------------------------------------------------------------

export type Level = "ok" | "warning" | "critical";

export const percent = (u: Usage) =>
  u.total > 0 ? (u.used / u.total) * 100 : 0;

export const usageLevel = (value: number): Level =>
  value >= 90 ? "critical" : value >= 80 ? "warning" : "ok";

export const fullestDisk = (h: Health): Disk | undefined =>
  h.disks.reduce<Disk | undefined>(
    (worst, d) => (!worst || percent(d) > percent(worst) ? d : worst),
    undefined,
  );

/** Whether the last answer shows something to look at. */
export function needsAttention({ health, error }: HostHealth): boolean {
  if (error) return true;
  if (!health) return false;
  const disk = fullestDisk(health);
  // A busy CPU is normal work, so it does not count.
  return (
    !!health.failedUnits?.length ||
    (!!disk && usageLevel(percent(disk)) !== "ok") ||
    (!!health.memory && usageLevel(percent(health.memory)) === "critical")
  );
}
