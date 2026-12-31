import { useEffect, useState } from "react";
import {
  HeartPulse,
  Loader2,
  RefreshCw,
  Square,
  SquareTerminal,
} from "lucide-react";
import { formatBytes } from "@/components/approval-dialog";
import { Button } from "@/components/ui/button";
import { Badge, Tooltip } from "@/components/ui/misc";
import {
  fullestDisk,
  needsAttention,
  percent,
  usageLevel,
  useHealth,
  watchHealth,
  type HealthFailure,
  type HostHealth,
  type Level,
} from "@/lib/health";
import { useHosts, type Host } from "@/lib/hosts";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { dateLocale, dayMonth, tr, trError } from "@/lib/i18n";

const BAR: Record<Level, string> = {
  ok: "bg-primary",
  warning: "bg-warning",
  critical: "bg-destructive",
};
const TEXT: Record<Level, string> = {
  ok: "",
  warning: "text-warning",
  critical: "text-destructive",
};

const COLUMNS =
  "grid grid-cols-[minmax(9rem,1.4fr)_repeat(3,minmax(6.5rem,1fr))_7rem_7.5rem_4rem] items-center gap-x-4 px-4";

/** Failed services named in a row before "+n". */
const MAX_NAMES = 4;

function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return tr("just now");
  if (minutes < 60) return tr("{n} min ago", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tr("{n} h ago", { n: hours });
  return new Date(at).toLocaleDateString(dateLocale(), dayMonth());
}

function failureText(e: HealthFailure): string {
  switch (e.status) {
    case "unknown-host-key":
      return tr(
        "This server's key is not trusted yet. Open a terminal to it once and check the fingerprint.",
      );
    case "host-key-changed":
      return tr("Server key has changed");
    case "auth-failed":
      return tr("Server refused the login");
    case "error":
      return trError(e.message);
  }
}

function Meter({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | null;
  detail?: string;
}) {
  if (value === null)
    return <span className="text-muted-foreground">{"—"}</span>;
  const shown = Math.round(Math.min(100, Math.max(0, value)));
  const level = usageLevel(value);
  const meter = (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={shown}
      aria-valuemin={0}
      aria-valuemax={100}
      className="w-full"
    >
      <span className={cn("font-medium tabular-nums", TEXT[level])}>
        {shown}%
      </span>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", BAR[level])}
          style={{ width: `${shown}%` }}
        />
      </div>
    </div>
  );
  return detail ? (
    <Tooltip
      content={<span className="whitespace-pre-line">{detail}</span>}
      side="top"
    >
      {meter}
    </Tooltip>
  ) : (
    meter
  );
}

function Row({
  host,
  result,
  busy,
  live,
  now,
}: {
  host: Host;
  result: HostHealth | undefined;
  busy: boolean;
  live: boolean;
  now: number;
}) {
  const h = result?.health;
  const disk = h && fullestDisk(h);
  const units = h?.failedUnits;
  const size = (u: { used: number; total: number }) =>
    `${formatBytes(u.used)} / ${formatBytes(u.total)}`;
  const cpuDetail = [
    h?.cpus && tr("{n} CPU(s)", { n: h.cpus }),
    h?.load && tr("load {values}", { values: h.load.join("  ") }),
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <li className="py-3">
      <div className={COLUMNS}>
        <div className="min-w-0">
          <p className="truncate font-medium">{host.alias}</p>
          {h?.uptimeSecs != null && (
            <p className="truncate text-xs text-muted-foreground">
              {h.uptimeSecs >= 86_400
                ? tr("up {n} d", { n: Math.floor(h.uptimeSecs / 86_400) })
                : tr("up {n} h", { n: Math.floor(h.uptimeSecs / 3600) })}
            </p>
          )}
        </div>
        <Meter label={tr("CPU")} value={h?.cpu ?? null} detail={cpuDetail} />
        <Meter
          label={tr("Memory")}
          value={h?.memory ? percent(h.memory) : null}
          detail={h?.memory ? size(h.memory) : undefined}
        />
        <Meter
          label={tr("Fullest disk")}
          value={disk ? percent(disk) : null}
          detail={h?.disks
            .map((d) => `${d.mount}  ${Math.round(percent(d))}%  ${size(d)}`)
            .join("\n")}
        />
        <div>
          {!units ? (
            <span className="text-muted-foreground">{"—"}</span>
          ) : units.length ? (
            <Badge variant="destructive">
              {tr("{n} failed", { n: units.length })}
            </Badge>
          ) : (
            <Badge variant="success">{tr("OK")}</Badge>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {result?.at ? ago(result.at, now) : tr("Not checked")}
          {live && (
            <span className="flex items-center gap-1.5 text-success">
              <span className="size-1.5 rounded-full bg-success" />
              {tr("Live")}
            </span>
          )}
        </div>
        <div className="flex justify-end">
          <Tooltip content={tr("Open terminal")}>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={tr("Open terminal on {name}", { name: host.alias })}
              onClick={() => useTabs.getState().openTerminal(host)}
            >
              <SquareTerminal />
            </Button>
          </Tooltip>
          <Tooltip content={tr("Refresh")}>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={busy}
              aria-label={tr("Refresh {name}", { name: host.alias })}
              onClick={() => void useHealth.getState().refresh(host.id)}
            >
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
          </Tooltip>
        </div>
      </div>
      {!!units?.length && (
        <p className="mt-1.5 px-4 font-mono text-[11.5px] break-all text-destructive">
          {units.slice(0, MAX_NAMES).join(", ")}
          {units.length > MAX_NAMES && ` +${units.length - MAX_NAMES}`}
        </p>
      )}
      {result?.error && (
        <p className="mt-1.5 px-4 text-xs break-words text-destructive">
          {failureText(result.error)}
        </p>
      )}
    </li>
  );
}

export function HealthView({ visible }: { visible: boolean }) {
  const hosts = useHosts((s) => s.hosts);
  const { results, busy, live, refreshingAll } = useHealth();
  const [now, setNow] = useState(() => Date.now());

  // Nothing is read while another tab is in front.
  useEffect(() => (visible ? watchHealth() : undefined), [visible]);

  useEffect(() => {
    if (!visible) return;
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, [visible]);

  const attention = hosts.filter(
    (h) => results[h.id] && needsAttention(results[h.id]),
  ).length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-8 pt-10 pb-16">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <HeartPulse className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
              {tr("Server health")}
              {attention > 0 && (
                <Badge variant="warning">
                  {tr("{n} need attention", { n: attention })}
                </Badge>
              )}
            </h1>
            <p className="text-[13px] text-muted-foreground">
              {tr(
                "Termly never connects by itself: these are the last answers until you refresh. Servers you are already connected to update every 30 seconds while this page is open.",
              )}
            </p>
          </div>
          {refreshingAll ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => useHealth.getState().stopRefreshAll()}
            >
              <Square /> {tr("Stop")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={hosts.length === 0}
              onClick={() => void useHealth.getState().refreshAll()}
            >
              <RefreshCw /> {tr("Refresh all")}
            </Button>
          )}
        </div>

        {hosts.length === 0 ? (
          <p className="mt-10 text-center text-sm text-muted-foreground">
            {tr("No hosts yet.")}
          </p>
        ) : (
          <div className="mt-8 overflow-x-auto rounded-xl border bg-card">
            <div className="min-w-[56rem]">
              <div
                className={cn(
                  COLUMNS,
                  "border-b py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase",
                )}
              >
                <span>{tr("Host")}</span>
                <span>{tr("CPU")}</span>
                <span>{tr("Memory")}</span>
                <span>{tr("Fullest disk")}</span>
                <span>{tr("Services")}</span>
                <span>{tr("Checked")}</span>
                <span />
              </div>
              <ul className="divide-y text-[13px]">
                {hosts.map((h) => (
                  <Row
                    key={h.id}
                    host={h}
                    result={results[h.id]}
                    busy={busy.has(h.id)}
                    live={live.has(h.id)}
                    now={now}
                  />
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
