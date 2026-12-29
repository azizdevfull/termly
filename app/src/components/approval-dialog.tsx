import { useMemo, useState } from "react";
import { diffLines } from "diff";
import {
  Cable,
  Check,
  ChevronDown,
  Clock,
  FileText,
  Laptop,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge, Kbd } from "@/components/ui/misc";
import { Textarea } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import {
  toolLabel,
  useMcp,
  type ApprovalRequest,
  type PlanStep,
  type Remember,
  type WriteDiff,
} from "@/lib/mcp";
import { cn } from "@/lib/utils";
import { tr, trError, trRich } from "@/lib/i18n";

export function ApprovalDialog() {
  const approvals = useMcp((s) => s.approvals);
  const current = approvals[0];
  return (
    <Dialog open={!!current}>
      <DialogContent
        hideClose
        className="max-w-2xl"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          if (current) void answer(current.id, false);
        }}
      >
        {current && (
          <ApprovalBody
            key={current.id}
            request={current}
            queued={approvals.length - 1}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

async function answer(id: string, approved: boolean, command?: string) {
  try {
    await useMcp.getState().respond(id, approved, command);
  } catch (e) {
    toast.error(trError(e));
  }
}

async function approveAndRemember(r: ApprovalRequest, how: Remember) {
  try {
    await useMcp.getState().approveAndRemember(r.id, how);
    toast.success(
      how === "hour"
        ? tr("{agent} may run this on {host} for 1 hour", {
            agent: r.agent,
            host: r.hostAlias,
          })
        : tr("Agents may always run this on {host}", { host: r.hostAlias }),
      { description: tr("Take it back in AI agents → Rules.") },
    );
  } catch (e) {
    toast.error(tr("Could not save the rule"), { description: trError(e) });
  }
}

function ApprovalBody({
  request: r,
  queued,
}: {
  request: ApprovalRequest;
  queued: number;
}) {
  const [command, setCommand] = useState(r.command);
  const edited = r.editable && command.trim() !== r.command.trim();
  const approve = () => void answer(r.id, true, edited ? command : undefined);

  return (
    <div
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          approve();
        }
      }}
      className="flex min-h-0 flex-col"
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ShieldAlert className="size-4.5 text-warning" />
          {tr("{agent} wants to {tool}", {
            agent: r.agent,
            tool: toolLabel(r.tool).toLowerCase(),
          })}
          <Badge variant="outline" className="ml-1 font-mono">
            {r.hostAlias}
          </Badge>
          {r.asRoot && (
            <Badge variant="warning" title={tr("Runs through sudo")}>
              {tr("as root")}
            </Badge>
          )}
          {queued > 0 && (
            <span className="ml-auto text-xs font-normal text-muted-foreground">
              {tr("+{n} waiting", { n: queued })}
            </span>
          )}
        </DialogTitle>
        <DialogDescription>
          {tr(
            "Nothing runs until you approve. You can deny and tell the agent what to do instead.",
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 py-4">
        {r.risk && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
            <TriangleAlert className="size-4 shrink-0" />
            {tr("Flagged as risky: {risk}", { risk: trError(r.risk) })}
          </div>
        )}

        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {tr("Agent's reason")}
          </p>
          <p className="rounded-lg border bg-muted/40 px-3 py-2 text-[13px]">
            {r.reason ?? tr("No reason given.")}
          </p>
        </div>

        {r.steps.length > 0 ? (
          <PlanView steps={r.steps} />
        ) : r.upload ? (
          <UploadView upload={r.upload} />
        ) : r.download ? (
          <DownloadView download={r.download} />
        ) : r.readPath ? (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {tr("File to read")}
            </p>
            <p className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-[12.5px] break-all">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              {r.readPath}
            </p>
            <p className="mt-1.5 text-[11.5px] text-muted-foreground">
              {tr(
                "Its content goes to the agent and the AI provider behind it. Values that look like secrets are hidden, but Termly may miss some.",
              )}
            </p>
          </div>
        ) : r.tool === "open_tunnel" ? (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {tr("Port on this computer → where it leads from the server")}
            </p>
            <p className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-[12.5px] break-all">
              <Cable className="size-4 shrink-0 text-muted-foreground" />
              {r.command}
            </p>
            <p className="mt-1.5 text-[11.5px] text-muted-foreground">
              {tr(
                "What goes through it is not shown or asked about again. Termly closes it after the time shown; the agent or you can close it earlier, in Port forwarding.",
              )}
            </p>
          </div>
        ) : r.write ? (
          <div>
            <WriteView write={r.write} />
            <p className="mt-1.5 text-[11.5px] text-muted-foreground">
              {tr("The current file is kept as a .termly-bak copy next to it.")}
            </p>
          </div>
        ) : (
          <div>
            <p className="mb-1 flex items-center text-xs font-medium text-muted-foreground">
              {tr("Command")}
              {r.editable && (
                <span className="ml-auto font-normal">
                  {edited
                    ? tr("Edited — your version will run")
                    : tr("Editable")}
                </span>
              )}
            </p>
            {r.editable ? (
              <Textarea
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                spellCheck={false}
                rows={Math.min(10, Math.max(2, command.split("\n").length))}
                className={cn(
                  "font-mono text-[12.5px]",
                  edited && "border-warning",
                )}
              />
            ) : (
              <pre className="max-h-48 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 font-mono text-[12px] whitespace-pre-wrap">
                {r.command}
              </pre>
            )}
          </div>
        )}
      </div>

      <DialogFooter>
        <span className="mr-auto hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
          {trRich("{esc} deny · {enter} approve", {
            esc: <Kbd>Esc</Kbd>,
            enter: <Kbd>Ctrl Enter</Kbd>,
          })}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void answer(r.id, false)}
        >
          <X /> {tr("Deny")}
        </Button>
        <Button
          size="sm"
          variant={r.risk ? "destructive" : "default"}
          onClick={approve}
          autoFocus={!r.editable}
        >
          <Check /> {edited ? tr("Run my version") : tr("Approve")}
        </Button>
        {r.rememberable && !edited && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={tr("More ways to approve")}
              >
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>
                {tr("This exact command on {host}", { host: r.hostAlias })}
              </DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() => void approveAndRemember(r, "hour")}
              >
                <Clock /> {tr("Allow for 1 hour, this agent")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => void approveAndRemember(r, "always")}
              >
                <ShieldCheck /> {tr("Always allow, all agents")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </DialogFooter>
    </div>
  );
}

function WriteView({ write: w }: { write: WriteDiff }) {
  return (
    <>
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        {trRich(
          w.old === null && !w.oldTruncated
            ? "New file {path}"
            : "Changes to {path}",
          {
            path: <span className="font-mono text-foreground">{w.path}</span>,
          },
        )}
      </p>
      <DiffView before={w.old ?? ""} after={w.new} partial={w.oldTruncated} />
    </>
  );
}

function PlanView({ steps }: { steps: PlanStep[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        {tr("{n} steps, one after another", { n: steps.length })}
      </p>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li
            key={i}
            className={cn(
              "rounded-lg border px-3 py-2",
              s.risk && "border-destructive/40",
            )}
          >
            <p className="mb-1.5 flex flex-wrap items-center gap-2 text-[13px] font-medium">
              <span className="text-muted-foreground tabular-nums">
                {i + 1}.
              </span>
              {toolLabel(s.tool)}
              <Badge variant="outline" className="font-mono">
                {s.hostAlias}
              </Badge>
              {s.asRoot && (
                <Badge variant="warning" title={tr("Runs through sudo")}>
                  {tr("as root")}
                </Badge>
              )}
              {s.risk && (
                <span className="flex items-center gap-1 text-xs font-normal text-destructive">
                  <TriangleAlert className="size-3.5" /> {trError(s.risk)}
                </span>
              )}
            </p>
            {s.write ? (
              <WriteView write={s.write} />
            ) : (
              <pre className="max-h-48 overflow-auto rounded-md bg-muted/40 px-2 py-1.5 font-mono text-[12px] break-all whitespace-pre-wrap">
                {s.command}
              </pre>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-[11.5px] text-muted-foreground">
        {tr(
          "Approving runs all of them without asking again. Termly stops at the first step that fails; earlier steps stay in effect.",
        )}
      </p>
    </div>
  );
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

function UploadView({
  upload: u,
}: {
  upload: NonNullable<ApprovalRequest["upload"]>;
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1.5 rounded-lg border bg-muted/40 px-3 py-2.5 text-[12.5px]">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          {u.source ? (
            <Laptop className="size-3.5" />
          ) : (
            <Upload className="size-3.5" />
          )}
          {tr("From")}
        </span>
        <span className="font-mono break-all">
          {u.source ?? tr("Content sent by the agent")}
        </span>
        <span className="text-muted-foreground">{tr("To")}</span>
        <span className="font-mono break-all">{u.path}</span>
        <span className="text-muted-foreground">{tr("Size")}</span>
        <span>
          {formatBytes(u.bytes)}
          {u.mode && (
            <span className="ml-2 text-muted-foreground">
              {tr("mode {mode}", { mode: u.mode })}
            </span>
          )}
        </span>
        <span className="text-muted-foreground">SHA-256</span>
        <span className="font-mono text-[11px] break-all text-muted-foreground">
          {u.sha256}
        </span>
      </div>
      <p className="text-[11.5px] text-muted-foreground">
        {u.source
          ? `${tr("This copies a file from your computer to the server. Check that it holds nothing you want to keep private.")} `
          : ""}
        {tr("An existing file is kept as a .termly-bak copy next to it.")}
      </p>
    </div>
  );
}

function DownloadView({
  download: d,
}: {
  download: NonNullable<ApprovalRequest["download"]>;
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1.5 rounded-lg border bg-muted/40 px-3 py-2.5 text-[12.5px]">
        <span className="text-muted-foreground">{tr("From")}</span>
        <span className="font-mono break-all">{d.path}</span>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <Laptop className="size-3.5" /> {tr("To")}
        </span>
        <span className="font-mono break-all">{d.destination}</span>
        <span className="text-muted-foreground">{tr("Size")}</span>
        <span>{formatBytes(d.bytes)}</span>
      </div>
      <p className="text-[11.5px] text-muted-foreground">
        {tr(
          "This copies the whole file to your computer, with any secrets in it. An agent that can read files here can read it too.",
        )}
      </p>
    </div>
  );
}

interface Row {
  kind: "add" | "del" | "same" | "fold";
  text: string;
}

/** Unified diff with long unchanged runs folded. */
export function DiffView({
  before,
  after,
  partial,
}: {
  before: string;
  after: string;
  partial?: boolean;
}) {
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const part of diffLines(before, after)) {
      const lines = part.value.replace(/\n$/, "").split("\n");
      const kind: Row["kind"] = part.added
        ? "add"
        : part.removed
          ? "del"
          : "same";
      if (kind === "same" && lines.length > 8) {
        out.push(...lines.slice(0, 3).map((text) => ({ kind, text })));
        out.push({
          kind: "fold",
          text: tr("{n} unchanged lines", { n: lines.length - 6 }),
        });
        out.push(...lines.slice(-3).map((text) => ({ kind, text })));
      } else {
        out.push(...lines.map((text) => ({ kind, text })));
      }
    }
    return out;
  }, [before, after]);

  return (
    <div className="max-h-72 overflow-auto rounded-lg border bg-muted/30 py-1 font-mono text-[12px] leading-[1.45]">
      {partial && (
        <p className="px-3 py-1 text-warning">
          {tr(
            "The current file could not be read in full; the diff may be incomplete.",
          )}
        </p>
      )}
      {rows.map((row, i) =>
        row.kind === "fold" ? (
          <div
            key={i}
            className="my-0.5 bg-muted px-3 text-center text-[11px] text-muted-foreground"
          >
            ⋯ {row.text}
          </div>
        ) : (
          <div
            key={i}
            className={cn(
              "px-3 whitespace-pre-wrap",
              row.kind === "add" && "bg-success/12 text-success",
              row.kind === "del" && "bg-destructive/12 text-destructive",
            )}
          >
            <span className="inline-block w-4 select-none opacity-60">
              {row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "}
            </span>
            {row.text}
          </div>
        ),
      )}
    </div>
  );
}
