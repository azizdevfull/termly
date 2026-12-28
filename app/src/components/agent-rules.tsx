import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, Label } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHosts } from "@/lib/hosts";
import {
  useMcp,
  type AgentToken,
  type Grant,
  type RuleAction,
  type RuleScope,
  type UserRule,
} from "@/lib/mcp";
import { cn } from "@/lib/utils";
import { dateLocale, tr, trError, trRich, type TextKey } from "@/lib/i18n";

const ACTIONS: { value: RuleAction; label: TextKey }[] = [
  { value: "ask", label: "Always ask" },
  { value: "allow", label: "Allow" },
  { value: "deny", label: "Deny" },
];

const ACTION_BADGE: Record<RuleAction, "warning" | "success" | "destructive"> =
  {
    ask: "warning",
    allow: "success",
    deny: "destructive",
  };

/** `all`, `host:<id>` or `tag:<name>`, for the scope picker. */
const scopeKey = (s: RuleScope) =>
  s.kind === "all"
    ? "all"
    : s.kind === "host"
      ? `host:${s.id}`
      : `tag:${s.tag}`;

function parseScope(key: string): RuleScope {
  if (key.startsWith("host:")) return { kind: "host", id: key.slice(5) };
  if (key.startsWith("tag:")) return { kind: "tag", tag: key.slice(4) };
  return { kind: "all" };
}

const SPECIFICITY = { host: 0, tag: 1, all: 2 } as const;

export function AgentRules({
  rules,
  grants,
  agents,
}: {
  rules: UserRule[];
  grants: Grant[];
  agents: AgentToken[];
}) {
  const hosts = useHosts((s) => s.hosts);
  const tags = useMemo(
    () =>
      [...new Set(hosts.flatMap((h) => h.tags))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [hosts],
  );
  const [scope, setScope] = useState("all");
  const [pattern, setPattern] = useState("");
  const [action, setAction] = useState<RuleAction>("ask");
  const [busy, setBusy] = useState(false);
  const actions = ACTIONS.map((a) => ({ ...a, label: tr(a.label) }));

  const scopeLabel = (s: RuleScope) => {
    if (s.kind === "all") return tr("All hosts");
    if (s.kind === "tag") return `#${s.tag}`;
    return hosts.find((h) => h.id === s.id)?.alias ?? tr("Removed host");
  };

  const save = async (next: UserRule[]) => {
    setBusy(true);
    try {
      await useMcp.getState().setRules(next);
      return true;
    } catch (e) {
      toast.error(tr("Could not save the rule"), { description: trError(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      await useMcp.getState().revokeGrant(id);
    } catch (e) {
      toast.error(trError(e));
    }
  };

  const add = async () => {
    const rule: UserRule = {
      id: "",
      scope: parseScope(scope),
      pattern: pattern.trim(),
      action,
    };
    if (await save([...rules, rule])) setPattern("");
  };

  const sorted = [...rules].sort(
    (a, b) =>
      SPECIFICITY[a.scope.kind] - SPECIFICITY[b.scope.kind] ||
      scopeLabel(a.scope).localeCompare(scopeLabel(b.scope)),
  );

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {trRich(
          "A rule matches an agent's command, or the file path for file tools. {star} matches any text. The most specific rule wins (host, then tag, then all hosts). Blocked commands stay blocked, read-only hosts stay read-only, and an allow rule never covers chained commands such as {example}.",
          {
            star: <code className="font-mono text-foreground">*</code>,
            example: <code className="font-mono text-foreground">a; b</code>,
          },
        )}
      </p>

      {sorted.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {sorted.map((r) => (
            <li
              key={r.id}
              className="flex items-center gap-2 px-3 py-1.5 text-[13px]"
            >
              <Badge variant="outline" className="max-w-32 shrink-0 truncate">
                {scopeLabel(r.scope)}
              </Badge>
              <code
                className="min-w-0 flex-1 truncate font-mono text-[12px]"
                title={r.pattern}
              >
                {r.pattern}
              </code>
              {r.exact && (
                <Badge
                  variant="outline"
                  className="shrink-0"
                  title={tr(
                    "Only this exact command. Risky commands still ask.",
                  )}
                >
                  {tr("exact")}
                </Badge>
              )}
              <Badge variant={ACTION_BADGE[r.action]} className="shrink-0">
                {actions.find((a) => a.value === r.action)?.label}
              </Badge>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={tr("Remove rule")}
                disabled={busy}
                onClick={() => void save(rules.filter((x) => x.id !== r.id))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-3 text-center text-xs text-muted-foreground">
          {tr("No rules yet. Each host's access level decides.")}
        </p>
      )}

      {grants.length > 0 && (
        <div>
          <Label>{tr("Allowed for a while")}</Label>
          <ul className="mt-1.5 divide-y rounded-lg border">
            {grants.map((g) => (
              <li
                key={g.id}
                className="flex items-center gap-2 px-3 py-1.5 text-[13px]"
              >
                <Badge variant="outline" className="max-w-32 shrink-0 truncate">
                  {scopeLabel({ kind: "host", id: g.hostId })}
                </Badge>
                <code
                  className="min-w-0 flex-1 truncate font-mono text-[12px]"
                  title={g.command}
                >
                  {g.command}
                </code>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {tr("{agent}, until {time}", {
                    agent: agents.find((a) => a.id === g.agentId)?.name ?? "?",
                    time: new Date(g.expires).toLocaleTimeString(dateLocale(), {
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                  })}
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={tr("Take back")}
                  onClick={() => void revoke(g.id)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        className="space-y-2 rounded-lg border bg-muted/30 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (pattern.trim()) void add();
        }}
      >
        <Label>{tr("New rule")}</Label>
        <div className="flex gap-2">
          <Select value={scope} onValueChange={setScope}>
            <SelectTrigger
              aria-label={tr("Where the rule applies")}
              className="w-44 shrink-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("All hosts")}</SelectItem>
              {tags.length > 0 && (
                <SelectGroup>
                  <SelectSeparator />
                  <SelectLabel>{tr("Tags")}</SelectLabel>
                  {tags.map((t) => (
                    <SelectItem
                      key={t}
                      value={scopeKey({ kind: "tag", tag: t })}
                    >
                      #{t}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {hosts.length > 0 && (
                <SelectGroup>
                  <SelectSeparator />
                  <SelectLabel>{tr("Hosts")}</SelectLabel>
                  {hosts.map((h) => (
                    <SelectItem
                      key={h.id}
                      value={scopeKey({ kind: "host", id: h.id })}
                    >
                      {h.alias}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <Input
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="docker compose * restart"
            spellCheck={false}
            className="font-mono text-[12.5px]"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="w-64">
            <Segmented<RuleAction>
              value={action}
              onChange={setAction}
              options={actions}
            />
          </div>
          <Button
            type="submit"
            size="sm"
            className="ml-auto"
            disabled={busy || !pattern.trim()}
          >
            <Plus /> {tr("Add rule")}
          </Button>
        </div>
        <p
          className={cn(
            "text-[11.5px] text-muted-foreground",
            action === "allow" && "text-warning",
          )}
        >
          {action === "ask" &&
            tr("Asks you first, even on auto hosts and for read-only tools.")}
          {action === "allow" &&
            tr(
              "Runs without asking, even if Termly would flag it as risky. Keep the pattern narrow.",
            )}
          {action === "deny" &&
            tr("The agent is refused and told not to work around it.")}
        </p>
      </form>
    </div>
  );
}
