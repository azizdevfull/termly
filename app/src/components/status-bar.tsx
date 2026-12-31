import { Activity, HeartPulse } from "lucide-react";
import { PortsButton } from "@/components/ports-dialog";
import { Tooltip } from "@/components/ui/misc";
import { useHosts } from "@/lib/hosts";
import { useKeys } from "@/lib/shortcuts";
import { useMcp } from "@/lib/mcp";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { tr, trError } from "@/lib/i18n";

export function StatusBar({ version }: { version: string | null }) {
  const hostCount = useHosts((s) => s.hosts.length);
  const status = useMcp((s) => s.status);
  const busy = useMcp(
    (s) =>
      s.activity.filter(
        (a) => a.status === "running" || a.status === "waiting-approval",
      ).length,
  );
  const activityKeys = useKeys("activity");
  return (
    <div className="flex h-6 shrink-0 items-center gap-3 border-t bg-rail px-3 text-[11.5px] text-muted-foreground">
      <span>
        {hostCount === 0 ? tr("No hosts") : tr("{n} host(s)", { n: hostCount })}
      </span>
      <span className="ml-auto" />
      <Tooltip content={tr("Server health")} side="top">
        <button
          type="button"
          onClick={() => useTabs.getState().openHealth()}
          className="flex items-center gap-1.5 rounded px-1 hover:bg-accent hover:text-foreground"
        >
          <HeartPulse className="size-3" />
          {tr("Health")}
        </button>
      </Tooltip>
      <PortsButton />
      <Tooltip content={tr("AI activity")} shortcut={activityKeys} side="top">
        <button
          type="button"
          onClick={() => useMcp.getState().togglePanel()}
          className="flex items-center gap-1.5 rounded px-1 hover:bg-accent hover:text-foreground"
        >
          <Activity className="size-3" />
          {busy > 0 ? tr("{n} active", { n: busy }) : tr("Activity")}
        </button>
      </Tooltip>
      <Tooltip
        content={
          status?.error
            ? trError(status.error)
            : status?.running
              ? tr("Agents connect to {url}", { url: status.url })
              : tr("Connect an AI agent")
        }
        side="top"
      >
        <button
          type="button"
          onClick={() => useMcp.getState().openConnect(true)}
          className="flex items-center gap-1.5 rounded px-1 hover:bg-accent hover:text-foreground"
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              status?.running
                ? "bg-success"
                : status?.error
                  ? "bg-destructive"
                  : "bg-muted-foreground/50",
            )}
          />
          {status?.running ? tr("MCP on") : tr("MCP off")}
        </button>
      </Tooltip>
      <Tooltip content={tr("What's new")} side="top">
        <button
          type="button"
          onClick={() => useTabs.getState().openWhatsNew()}
          className={cn(
            "rounded px-1 hover:bg-accent hover:text-foreground",
            !version && "opacity-50",
          )}
        >
          {version ? `v${version}` : "dev"}
        </button>
      </Tooltip>
    </div>
  );
}
