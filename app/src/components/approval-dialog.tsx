import { useMemo, useState } from "react";
import { diffLines } from "diff";
import {
  Cable,
  Check,
  FileText,
  Laptop,
  ShieldAlert,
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
import { toolLabel, useMcp, type ApprovalRequest } from "@/lib/mcp";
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

        {r.upload ? (
          <UploadView upload={r.upload} />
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
                "Its content goes to the agent and the AI provider behind it.",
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
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              {trRich(
                r.write.old === null && !r.write.oldTruncated
                  ? "New file {path}"
                  : "Changes to {path}",
                {
                  path: (
                    <span className="font-mono text-foreground">
                      {r.write.path}
                    </span>
                  ),
                },
              )}
            </p>
            <DiffView
              before={r.write.old ?? ""}
              after={r.write.new}
              partial={r.write.oldTruncated}
            />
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
      </DialogFooter>
    </div>
  );
}

function formatBytes(n: number) {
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
