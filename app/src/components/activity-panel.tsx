import { useMemo, useState } from "react";
import {
  Ban,
  Bot,
  Clapperboard,
  CircleCheck,
  CircleX,
  Hourglass,
  Loader2,
  OctagonX,
  Search,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { openReplay } from "@/components/replay-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Tooltip } from "@/components/ui/misc";
import { UndoDialog } from "@/components/undo-dialog";
import { toolLabel, useMcp, type Activity } from "@/lib/mcp";
import { cn } from "@/lib/utils";
import { dateLocale, tr, trError, trKnown } from "@/lib/i18n";

const time = (ts: number) =>
  new Date(ts).toLocaleTimeString(dateLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const sameDay = (ts: number) =>
  new Date(ts).toDateString() === new Date().toDateString();

function StatusIcon({ a }: { a: Activity }) {
  const cls = "size-4 shrink-0";
  switch (a.status) {
    case "running":
      return <Loader2 className={cn(cls, "animate-spin text-primary")} />;
    case "waiting-approval":
      return <Hourglass className={cn(cls, "text-warning")} />;
    case "denied":
      return <Ban className={cn(cls, "text-destructive")} />;
    case "failed":
      return <CircleX className={cn(cls, "text-destructive")} />;
    case "done":
      return a.exitStatus === 0 ? (
        <CircleCheck className={cn(cls, "text-success")} />
      ) : (
        <TriangleAlert className={cn(cls, "text-warning")} />
      );
  }
}

function Row({ a }: { a: Activity }) {
  const [open, setOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  return (
    <li className="border-b">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full flex-col gap-1 px-3 py-2 text-left hover:bg-accent/50"
      >
        <span className="flex w-full items-center gap-2 text-[13px]">
          <StatusIcon a={a} />
          <span className="truncate font-medium">{toolLabel(a.tool)}</span>
          {a.host && (
            <Badge variant="outline" className="shrink-0 font-mono">
              {a.host}
            </Badge>
          )}
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">
            {sameDay(a.ts)
              ? time(a.ts)
              : new Date(a.ts).toLocaleDateString(dateLocale())}
          </span>
        </span>
        <span
          className={cn(
            "pl-6 font-mono text-[11.5px] text-muted-foreground",
            open ? "break-all whitespace-pre-wrap" : "truncate",
          )}
        >
          {a.detail}
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3 pl-9 text-[12px]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
            <dt>{tr("Agent")}</dt>
            <dd className="text-foreground">
              {a.agentId === "user" ? tr("You") : a.agent}
            </dd>
            {a.reason && (
              <>
                <dt>{tr("Reason")}</dt>
                <dd className="text-foreground">{a.reason}</dd>
              </>
            )}
            {a.decidedBy && (
              <>
                <dt>{tr("Decided by")}</dt>
                <dd className="text-foreground">
                  {trKnown(a.decidedBy)}
                  {a.edited && ` ${tr("(command edited)")}`}
                </dd>
              </>
            )}
            {a.exitStatus !== null && (
              <>
                <dt>{tr("Exit")}</dt>
                <dd className="text-foreground">{a.exitStatus}</dd>
              </>
            )}
            {a.durationMs !== null && (
              <>
                <dt>{tr("Took")}</dt>
                <dd className="text-foreground">
                  {(a.durationMs / 1000).toFixed(1)}s
                </dd>
              </>
            )}
            {!!a.redacted && (
              <>
                <dt>{tr("Hidden secrets")}</dt>
                <dd className="text-foreground">{a.redacted}</dd>
              </>
            )}
          </dl>
          {a.error && <p className="text-destructive">{trError(a.error)}</p>}
          {a.output && (
            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-[11px] whitespace-pre-wrap">
              {a.output}
            </pre>
          )}
          {a.undo && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setUndoing(true)}
            >
              <Undo2 /> {tr("Undo…")}
            </Button>
          )}
          {undoing && (
            <UndoDialog entry={a} onClose={() => setUndoing(false)} />
          )}
        </div>
      )}
    </li>
  );
}

export function ActivityPanel() {
  const activity = useMcp((s) => s.activity);
  const status = useMcp((s) => s.status);
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? activity.filter((a) =>
          [a.tool, toolLabel(a.tool), a.host, a.detail, a.agent, a.reason]
            .filter(Boolean)
            .some((v) => v!.toLowerCase().includes(q)),
        )
      : activity;
    return list.slice().reverse();
  }, [activity, query]);

  const busy = activity.filter(
    (a) => a.status === "running" || a.status === "waiting-approval",
  ).length;

  return (
    <div className="flex h-full min-w-0 flex-col bg-rail">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <Bot className="size-4 text-primary" />
        <span className="text-[13px] font-semibold">{tr("AI activity")}</span>
        {busy > 0 && (
          <Badge variant="outline" className="tabular-nums">
            {tr("{n} active", { n: busy })}
          </Badge>
        )}
        <span className="ml-auto flex items-center gap-1">
          <Tooltip content={tr("Replay AI sessions")}>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={tr("Replay AI sessions")}
              onClick={openReplay}
            >
              <Clapperboard />
            </Button>
          </Tooltip>
          {status?.running && (
            <Tooltip
              content={tr(
                "Kill switch: turn agent access off and cancel everything",
              )}
            >
              <Button
                size="sm"
                variant="destructive"
                className="h-7 px-2"
                onClick={() =>
                  void useMcp
                    .getState()
                    .kill()
                    .then(() => toast.success(tr("All agent access stopped")))
                    .catch((e: unknown) => toast.error(trError(e)))
                }
              >
                <OctagonX /> {tr("Stop all")}
              </Button>
            </Tooltip>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("Close")}
            onClick={() => useMcp.getState().togglePanel(false)}
          >
            <X />
          </Button>
        </span>
      </div>
      <div className="relative shrink-0 border-b p-2">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr("Search tool, host, command…")}
          className="h-8 pl-7 text-[13px]"
        />
      </div>
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-[13px] text-muted-foreground">
          <Bot className="size-6 opacity-50" />
          {query ? tr("Nothing matches.") : tr("No agent activity yet.")}
          {!query && !status?.running && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => useMcp.getState().openConnect(true)}
            >
              {tr("Connect an agent")}
            </Button>
          )}
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {rows.map((a) => (
            <Row key={a.id} a={a} />
          ))}
        </ul>
      )}
    </div>
  );
}
