import { Activity } from "lucide-react";
import { Tooltip } from "@/components/ui/misc";
import { useHosts } from "@/lib/hosts";
import { useMcp } from "@/lib/mcp";
import { checkForUpdates } from "@/lib/updater";
import { cn } from "@/lib/utils";

export function StatusBar({ version }: { version: string | null }) {
  const hostCount = useHosts((s) => s.hosts.length);
  const status = useMcp((s) => s.status);
  const busy = useMcp(
    (s) =>
      s.activity.filter(
        (a) => a.status === "running" || a.status === "waiting-approval",
      ).length,
  );
  return (
    <div className="flex h-6 shrink-0 items-center gap-3 border-t bg-rail px-3 text-[11.5px] text-muted-foreground">
      <span>{hostCount === 0 ? "No hosts" : `${hostCount} host(s)`}</span>
      <span className="ml-auto" />
      <Tooltip content="AI activity (Ctrl Shift A)" side="top">
        <button
          type="button"
          onClick={() => useMcp.getState().togglePanel()}
          className="flex items-center gap-1.5 rounded px-1 hover:bg-accent hover:text-foreground"
        >
          <Activity className="size-3" />
          {busy > 0 ? `${busy} active` : "Activity"}
        </button>
      </Tooltip>
      <Tooltip
        content={
          status?.error ??
          (status?.running
            ? `Agents connect to ${status.url}`
            : "Connect an AI agent")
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
          {status?.running ? "MCP on" : "MCP off"}
        </button>
      </Tooltip>
      {version ? (
        <Tooltip content="Check for updates" side="top">
          <button
            type="button"
            onClick={() => void checkForUpdates(true)}
            className="rounded px-1 hover:bg-accent hover:text-foreground"
          >
            v{version}
          </button>
        </Tooltip>
      ) : (
        <span className="opacity-50">dev</span>
      )}
    </div>
  );
}
