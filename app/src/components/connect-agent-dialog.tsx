import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  OctagonX,
  Power,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { confirmDestructive } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useMcp, type McpStatus } from "@/lib/mcp";
import { cn } from "@/lib/utils";

type Client = "claude-code" | "claude-desktop" | "cursor" | "other";

const isMac = navigator.userAgent.includes("Mac");

function snippet(client: Client, s: McpStatus, token: string) {
  const auth = `Bearer ${token}`;
  switch (client) {
    case "claude-code":
      return {
        where: "Run in a terminal:",
        text: `claude mcp add --transport http --scope user termly ${s.url} --header "Authorization: ${auth}"`,
      };
    case "claude-desktop":
      return {
        where: isMac
          ? "Add to ~/Library/Application Support/Claude/claude_desktop_config.json, then restart Claude Desktop:"
          : "Add to %APPDATA%\\Claude\\claude_desktop_config.json, then restart Claude Desktop:",
        text: JSON.stringify(
          { mcpServers: { termly: { command: s.exePath, args: ["mcp"] } } },
          null,
          2,
        ),
      };
    case "cursor":
      return {
        where: "Add to ~/.cursor/mcp.json:",
        text: JSON.stringify(
          {
            mcpServers: {
              termly: { url: s.url, headers: { Authorization: auth } },
            },
          },
          null,
          2,
        ),
      };
    case "other":
      return {
        where: "Any MCP client with streamable HTTP:",
        text: `URL:    ${s.url}\nHeader: Authorization: ${auth}`,
      };
  }
}

function CopyBlock({ text, shown }: { text: string; shown: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="max-h-52 overflow-auto rounded-lg border bg-muted/40 py-2.5 pr-11 pl-3 font-mono text-[12px] whitespace-pre-wrap break-all">
        {shown}
      </pre>
      <Button
        size="icon-sm"
        variant="ghost"
        className="absolute top-1.5 right-1.5"
        aria-label="Copy"
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => toast.error("Could not copy"),
          )
        }
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
    </div>
  );
}

export function ConnectAgentDialog() {
  const open = useMcp((s) => s.connectOpen);
  const status = useMcp((s) => s.status);
  const [client, setClient] = useState<Client>("claude-code");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  };

  const masked = status ? `${status.token.slice(0, 6)}${"•".repeat(20)}` : "";
  const code = status ? snippet(client, status, status.token) : null;
  const shown = status
    ? snippet(client, status, reveal ? status.token : masked)
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        useMcp.getState().openConnect(o);
        if (!o) setReveal(false);
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Connect an AI agent</DialogTitle>
          <DialogDescription>
            Agents reach your servers through Termly on this computer. They see
            host aliases only, never addresses, keys or passwords.
          </DialogDescription>
        </DialogHeader>

        {!status ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">
            Agent access is available in the desktop app.
          </p>
        ) : (
          <div className="space-y-4 overflow-y-auto px-5 pb-5">
            <div
              className={cn(
                "flex items-center gap-3 rounded-lg border px-3 py-2.5",
                status.running && "border-success/40 bg-success/8",
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  status.running ? "bg-success" : "bg-muted-foreground/50",
                )}
              />
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="font-medium">
                  {status.running
                    ? "Agent access is on"
                    : "Agent access is off"}
                </p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {status.running ? status.url : "Agents cannot connect"}
                </p>
              </div>
              {status.running && (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void run(() => useMcp.getState().kill())}
                >
                  <OctagonX /> Stop all
                </Button>
              )}
              {!status.running && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(() => useMcp.getState().setEnabled(true))
                  }
                >
                  <Power /> Turn on
                </Button>
              )}
            </div>

            {status.notice && (
              <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[13px]">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                {status.notice}
              </p>
            )}
            {status.error && (
              <p className="flex items-start gap-2 text-[13px] text-destructive">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                {status.error}
              </p>
            )}

            <div className="space-y-2">
              <Label>Set up your agent</Label>
              <Segmented<Client>
                value={client}
                onChange={setClient}
                options={[
                  { value: "claude-code", label: "Claude Code" },
                  { value: "claude-desktop", label: "Claude Desktop" },
                  { value: "cursor", label: "Cursor" },
                  { value: "other", label: "Other" },
                ]}
              />
              {code && shown && (
                <>
                  <p className="pt-1 text-xs text-muted-foreground">
                    {shown.where}
                  </p>
                  <CopyBlock text={code.text} shown={shown.text} />
                </>
              )}
              {client === "claude-desktop" && (
                <p className="text-xs text-muted-foreground">
                  Claude Desktop starts Termly as a small bridge; keep the
                  Termly app open while the agent works.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <span className="text-xs text-muted-foreground">
                The token works like a password for agent access.
              </span>
              <span className="ml-auto flex gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setReveal((r) => !r)}
                >
                  {reveal ? <EyeOff /> : <Eye />}
                  {reveal ? "Hide token" : "Show token"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const ok = await confirmDestructive({
                        title: "Issue a new token?",
                        description:
                          "Agents set up with the current token stop working until you copy the new setup into them.",
                        confirm: "New token",
                      });
                      if (ok) await useMcp.getState().rotateToken();
                    })
                  }
                >
                  <RefreshCw /> New token
                </Button>
                {status.enabled && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(() => useMcp.getState().setEnabled(false))
                    }
                  >
                    <Power /> Turn off
                  </Button>
                )}
              </span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
