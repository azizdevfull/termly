import type { ReactNode } from "react";
import {
  Bot,
  FileDown,
  Heart,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BrandMark } from "@/components/brand";
import { openShortcuts } from "@/components/shortcuts-dialog";
import { openSupport } from "@/components/support-dialog";
import { Badge, Kbd } from "@/components/ui/misc";
import { CHANGELOG } from "@/lib/changelog";
import { useHosts } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useMcp } from "@/lib/mcp";
import {
  ACTION_IDS,
  ACTIONS,
  keysOf,
  showCombo,
  useShortcuts,
} from "@/lib/shortcuts";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { tr, trKnown, trRich, type TextKey } from "@/lib/i18n";

const actions: {
  icon: ReactNode;
  title: TextKey;
  desc: TextKey;
  run?: () => void;
}[] = [
  {
    icon: <Plus />,
    title: "New host",
    desc: "Password, key or ssh-agent",
    run: () => useHosts.getState().openEditor(null),
  },
  {
    icon: <FileDown />,
    title: "Import SSH config",
    desc: "Bring hosts from ~/.ssh/config",
    run: () => void importSshConfig(),
  },
  {
    icon: <Bot />,
    title: "Connect an agent",
    desc: "Claude Code, Claude Desktop, Cursor",
    run: () => useMcp.getState().openConnect(true),
  },
];

export function Welcome() {
  const custom = useShortcuts((s) => s.custom);
  const shortcuts: [string, TextKey][] = [
    ["Double-click", "Open a terminal on a host"],
    ...ACTION_IDS.flatMap((id): [string, TextKey][] => {
      const keys = keysOf(id, custom)[0];
      return keys ? [[showCombo(keys), ACTIONS[id].label]] : [];
    }),
    ["Ctrl 1…9", "Go to tab"],
  ];
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-8 pt-[9vh] pb-16">
        <div className="flex items-center gap-4">
          <BrandMark size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">Termly</h1>
            <p className="text-muted-foreground">
              {tr(
                "SSH client and safe MCP gateway · agents do the work, you keep the keys",
              )}
            </p>
          </div>
          {CHANGELOG[0] && (
            <button
              type="button"
              onClick={() => useTabs.getState().openWhatsNew()}
              className="flex shrink-0 items-center gap-1.5 self-start rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <Sparkles className="size-3.5 text-primary" />
              {tr("What's new in {version}", { version: CHANGELOG[0].version })}
            </button>
          )}
        </div>

        <div className="mt-8 grid grid-cols-3 gap-3">
          {actions.map((a) => (
            <button
              key={a.title}
              type="button"
              onClick={a.run}
              disabled={!a.run}
              className={cn(
                "flex flex-col items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-xs transition-all",
                a.run
                  ? "hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"
                  : "cursor-default",
              )}
            >
              <div className="flex w-full items-center justify-between">
                <span className="flex size-8 items-center justify-center rounded-lg bg-primary/12 text-primary [&_svg]:size-4">
                  {a.icon}
                </span>
                {!a.run && <Badge variant="outline">{tr("Soon")}</Badge>}
              </div>
              <span>
                <span className="block font-medium">{tr(a.title)}</span>
                <span className="block text-xs text-muted-foreground">
                  {tr(a.desc)}
                </span>
              </span>
            </button>
          ))}
        </div>

        <div className="mt-10 flex items-start gap-3 rounded-xl border bg-card p-4">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
            <ShieldCheck className="size-4" />
          </span>
          <div className="text-[13px]">
            <p className="font-medium">{tr("How agents reach your servers")}</p>
            <p className="mt-1 text-muted-foreground">
              {trRich(
                "Agents see host aliases only, never keys or passwords. Each host has a level: {readOnly}, {ask} or {auto}. Dangerous commands always wait for your approval, and every action is logged.",
                {
                  readOnly: (
                    <span className="font-mono">{tr("read-only")}</span>
                  ),
                  ask: <span className="font-mono">{tr("ask")}</span>,
                  auto: <span className="font-mono">{tr("auto")}</span>,
                },
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openSupport}
          className="mt-3 flex w-full items-center gap-3 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
            <Heart className="size-4" />
          </span>
          <span className="text-[13px]">
            <span className="block font-medium">{tr("Support Termly")}</span>
            <span className="block text-muted-foreground">
              {tr(
                "Termly is free and open source. A star on GitHub helps other people find it.",
              )}
            </span>
          </span>
        </button>

        <div className="mt-10 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {tr("Shortcuts")}
          </h2>
          <button
            type="button"
            onClick={openShortcuts}
            className="text-xs text-primary hover:underline"
          >
            {tr("Customize…")}
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-x-8 gap-y-2.5 text-[13px]">
          {shortcuts.map(([k, d]) => (
            <div
              key={d}
              className="flex items-center justify-between border-b border-dashed pb-2"
            >
              <span className="text-muted-foreground">{tr(d)}</span>
              <Kbd>{trKnown(k)}</Kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
