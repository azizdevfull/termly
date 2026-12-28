import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  MoreHorizontal,
  OctagonX,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { AgentRules } from "@/components/agent-rules";
import { ask } from "@/components/ask-dialog";
import { confirmDestructive } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Label } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useMcp, type AgentToken, type McpStatus } from "@/lib/mcp";
import { cn } from "@/lib/utils";
import { tr, trError, trRich } from "@/lib/i18n";

type Client = "claude-code" | "claude-desktop" | "cursor" | "other";
type Tab = "agents" | "rules";

const isMac = navigator.userAgent.includes("Mac");

function snippet(
  client: Client,
  s: McpStatus,
  agent: AgentToken,
  token: string,
) {
  const auth = `Bearer ${token}`;
  switch (client) {
    case "claude-code":
      return {
        where: tr("Run in a terminal:"),
        text: `claude mcp add --transport http --scope user termly ${s.url} --header "Authorization: ${auth}"`,
      };
    case "claude-desktop":
      return {
        where: tr("Add to {path}, then restart Claude Desktop:", {
          path: isMac
            ? "~/Library/Application Support/Claude/claude_desktop_config.json"
            : "%APPDATA%\\Claude\\claude_desktop_config.json",
        }),
        text: JSON.stringify(
          {
            mcpServers: {
              termly: {
                command: s.exePath,
                args: ["mcp", "--agent", agent.id],
              },
            },
          },
          null,
          2,
        ),
      };
    case "cursor":
      return {
        where: tr("Add to {path}:", { path: "~/.cursor/mcp.json" }),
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
        where: tr("Any MCP client with streamable HTTP:"),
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
        aria-label={tr("Copy")}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => toast.error(tr("Could not copy")),
          )
        }
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
    </div>
  );
}

async function attempt(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    toast.error(trError(e));
  }
}

async function askName(title: string, initial = "") {
  const name = await ask({
    title,
    description: initial
      ? undefined
      : tr(
          "Each agent gets its own token, shows up by this name in approvals and the activity log, and can be turned off on its own.",
        ),
    confirm: initial ? tr("Rename") : tr("Add agent"),
    input: { placeholder: tr("e.g. Claude Code on laptop"), initial },
  });
  return name?.trim() || null;
}

function AgentRow({
  agent,
  selected,
  onSelect,
}: {
  agent: AgentToken;
  selected: boolean;
  onSelect: () => void;
}) {
  const mcp = useMcp.getState();
  return (
    <li
      className={cn(
        "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px]",
        selected ? "bg-accent/70" : "hover:bg-accent/40",
      )}
      onClick={onSelect}
    >
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          agent.enabled ? "bg-success" : "bg-muted-foreground/40",
        )}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate font-medium",
          !agent.enabled && "text-muted-foreground line-through",
        )}
      >
        {agent.name}
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-[11.5px]"
        onClick={(e) => {
          e.stopPropagation();
          void attempt(() =>
            mcp.updateAgent(agent.id, { enabled: !agent.enabled }),
          );
        }}
      >
        <Power className="size-3.5" />
        {agent.enabled ? tr("On") : tr("Off")}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={tr("{name} options", { name: agent.name })}
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem
            onSelect={() =>
              void askName(tr("Rename agent"), agent.name).then((name) =>
                name
                  ? attempt(() => mcp.updateAgent(agent.id, { name }))
                  : undefined,
              )
            }
          >
            <Pencil /> {tr("Rename")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() =>
              void confirmDestructive({
                title: tr("New token for {name}?", { name: agent.name }),
                description: tr(
                  "Its current setup stops working and anything it is doing now is stopped. Copy the new setup into the agent afterwards.",
                ),
                confirm: tr("New token"),
              }).then((ok) =>
                ok ? attempt(() => mcp.rotateAgent(agent.id)) : undefined,
              )
            }
          >
            <RefreshCw /> {tr("New token")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() =>
              void confirmDestructive({
                title: tr("Remove {name}?", { name: agent.name }),
                description: tr(
                  "Its token stops working at once and anything it is doing now is stopped. Its past activity stays in the log.",
                ),
                confirm: tr("Remove"),
              }).then((ok) =>
                ok ? attempt(() => mcp.removeAgent(agent.id)) : undefined,
              )
            }
          >
            <Trash2 /> {tr("Remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function AgentsTab({ status }: { status: McpStatus }) {
  const [client, setClient] = useState<Client>("claude-code");
  const [reveal, setReveal] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const agent =
    status.agents.find((a) => a.id === selectedId) ?? status.agents[0];

  const add = async () => {
    const name = await askName(tr("Add an agent"));
    if (!name) return;
    await attempt(async () => {
      const created = await useMcp.getState().addAgent(name);
      if (created) {
        setSelectedId(created.id);
        setReveal(false);
      }
    });
  };

  const masked = agent ? `${agent.token.slice(0, 6)}${"•".repeat(20)}` : "";
  const code = agent ? snippet(client, status, agent, agent.token) : null;
  const shown = agent
    ? snippet(client, status, agent, reveal ? agent.token : masked)
    : null;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center">
          <Label>{tr("Agents")}</Label>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => void add()}
          >
            <Plus /> {tr("Add agent")}
          </Button>
        </div>
        {status.agents.length > 0 ? (
          <ul className="max-h-44 divide-y overflow-y-auto rounded-lg border">
            {status.agents.map((a) => (
              <AgentRow
                key={a.id}
                agent={a}
                selected={a.id === agent?.id}
                onSelect={() => {
                  setSelectedId(a.id);
                  setReveal(false);
                }}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-3 text-center text-xs text-muted-foreground">
            {tr("No agents. Add one to get its setup.")}
          </p>
        )}
      </div>

      {agent && code && shown && (
        <div className="space-y-2">
          <Label>
            {trRich("Set up {name}", {
              name: <span className="text-foreground">{agent.name}</span>,
            })}
          </Label>
          <Segmented<Client>
            value={client}
            onChange={setClient}
            options={[
              { value: "claude-code", label: "Claude Code" },
              { value: "claude-desktop", label: "Claude Desktop" },
              { value: "cursor", label: tr("Cursor") },
              { value: "other", label: tr("Other") },
            ]}
          />
          <p className="pt-1 text-xs text-muted-foreground">{shown.where}</p>
          <CopyBlock text={code.text} shown={shown.text} />
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {client === "claude-desktop"
                ? tr(
                    "Claude Desktop starts Termly as a small bridge; keep the app open.",
                  )
                : tr("The token works like a password for this agent.")}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => setReveal((r) => !r)}
            >
              {reveal ? <EyeOff /> : <Eye />}
              {reveal ? tr("Hide token") : tr("Show token")}
            </Button>
          </div>
          {!agent.enabled && (
            <p className="flex items-center gap-2 text-[12.5px] text-warning">
              <TriangleAlert className="size-4 shrink-0" />
              {tr(
                "This agent is off; Termly refuses its calls until you turn it on.",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ConnectAgentDialog() {
  const open = useMcp((s) => s.connectOpen);
  const status = useMcp((s) => s.status);
  const [tab, setTab] = useState<Tab>("agents");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(trError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => useMcp.getState().openConnect(o)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{tr("AI agents")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Agents reach your servers through Termly on this computer. They see host aliases only, never addresses, keys or passwords.",
            )}
          </DialogDescription>
        </DialogHeader>

        {!status ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">
            {tr("Agent access is available in the desktop app.")}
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
                    ? tr("Agent access is on")
                    : tr("Agent access is off")}
                </p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {status.running ? status.url : tr("Agents cannot connect")}
                </p>
              </div>
              {status.running ? (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(() => useMcp.getState().setEnabled(false))
                    }
                  >
                    <Power /> {tr("Turn off")}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => void run(() => useMcp.getState().kill())}
                  >
                    <OctagonX /> {tr("Stop all")}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(() => useMcp.getState().setEnabled(true))
                  }
                >
                  <Power /> {tr("Turn on")}
                </Button>
              )}
            </div>

            {status.notice && (
              <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[13px]">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                {trError(status.notice)}
              </p>
            )}
            {status.error && (
              <p className="flex items-start gap-2 text-[13px] text-destructive">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                {trError(status.error)}
              </p>
            )}

            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                {
                  value: "agents",
                  label: tr("Agents ({n})", { n: status.agents.length }),
                },
                {
                  value: "rules",
                  label: tr("Rules ({n})", { n: status.rules.length }),
                },
              ]}
            />
            {tab === "agents" ? (
              <AgentsTab status={status} />
            ) : (
              <AgentRules
                rules={status.rules}
                grants={status.grants}
                agents={status.agents}
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
