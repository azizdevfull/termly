import type { ReactNode } from "react";
import { Bot, FileDown, Plus, ShieldCheck, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Badge, Kbd } from "@/components/ui/misc";
import { CHANGELOG } from "@/lib/changelog";
import { useHosts } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useMcp } from "@/lib/mcp";
import { SHORTCUTS } from "@/lib/shortcuts";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";

const actions: {
  icon: ReactNode;
  title: string;
  desc: string;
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

const shortcuts: [string, string][] = [
  ["Double-click", "Open a terminal on a host"],
  ...SHORTCUTS,
];

export function Welcome() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-8 pt-[9vh] pb-16">
        <div className="flex items-center gap-4">
          <BrandMark size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">Termly</h1>
            <p className="text-muted-foreground">
              SSH client and safe MCP gateway · agents do the work, you keep the
              keys
            </p>
          </div>
          {CHANGELOG[0] && (
            <button
              type="button"
              onClick={() => useTabs.getState().openWhatsNew()}
              className="flex shrink-0 items-center gap-1.5 self-start rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <Sparkles className="size-3.5 text-primary" />
              What&apos;s new in {CHANGELOG[0].version}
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
                {!a.run && <Badge variant="outline">Soon</Badge>}
              </div>
              <span>
                <span className="block font-medium">{a.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {a.desc}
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
            <p className="font-medium">How agents reach your servers</p>
            <p className="mt-1 text-muted-foreground">
              Agents see host aliases only, never keys or passwords. Each host
              has a level: <span className="font-mono">read-only</span>,{" "}
              <span className="font-mono">ask</span> or{" "}
              <span className="font-mono">auto</span>. Dangerous commands always
              wait for your approval, and every action is logged.
            </p>
          </div>
        </div>

        <h2 className="mt-10 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Shortcuts
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-x-8 gap-y-2.5 text-[13px]">
          {shortcuts.map(([k, d]) => (
            <div
              key={k}
              className="flex items-center justify-between border-b border-dashed pb-2"
            >
              <span className="text-muted-foreground">{d}</span>
              <Kbd>{k}</Kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
