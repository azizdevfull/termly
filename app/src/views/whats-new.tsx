import { useState } from "react";
import { toast } from "sonner";
import { ChevronRight, Play, RefreshCw, Sparkles } from "lucide-react";
import { openPalette } from "@/components/command-palette";
import { openReplay } from "@/components/replay-dialog";
import { openSupport } from "@/components/support-dialog";
import { openShortcuts } from "@/components/shortcuts-dialog";
import { openSettings } from "@/components/settings-dialog";
import { Button } from "@/components/ui/button";
import { Badge, Kbd } from "@/components/ui/misc";
import {
  CHANGELOG,
  changesOf,
  segments,
  type Change,
  type ChangeKind,
  type Release,
} from "@/lib/changelog";
import { useHosts } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useMcp } from "@/lib/mcp";
import { useTunnels } from "@/lib/tunnels";
import { useSnippets } from "@/lib/snippets";
import { useTabs, type TerminalTab } from "@/lib/tabs";
import { checkForUpdates } from "@/lib/updater";
import { cn } from "@/lib/utils";
import { dateLocale, dayMonth, tr, type TextKey } from "@/lib/i18n";

/** The terminal tab a "Try it" works on: the active one, else the newest. */
function terminalTab(minPanes = 1): TerminalTab | undefined {
  const { tabs, active } = useTabs.getState();
  const terminals = tabs.filter(
    (t): t is TerminalTab =>
      t.kind === "terminal" && t.panes.length >= minPanes,
  );
  return terminals.find((t) => t.id === active) ?? terminals.at(-1);
}

/** "Try it" actions, by the id after `[try:` in CHANGELOG.md. */
const TRY_IT: Record<string, { label: TextKey; run: () => void }> = {
  split: {
    label: "Split a terminal",
    run: () => {
      const tab = terminalTab();
      if (!tab) {
        toast.info(tr("Open a terminal first, then split it"));
        openPalette("hosts");
        return;
      }
      useTabs.getState().setActive(tab.id);
      useTabs.getState().split("row");
    },
  },
  broadcast: {
    label: "Turn on broadcast",
    run: () => {
      const tab = terminalTab(2);
      if (!tab) {
        toast.info(tr("Broadcast needs a split terminal"), {
          description: tr("Split one first."),
        });
        return;
      }
      useTabs.getState().setActive(tab.id);
      if (!tab.broadcast) useTabs.getState().toggleBroadcast();
    },
  },
  snippets: {
    label: "Open snippets",
    run: () => useSnippets.getState().openDialog(true),
  },
  ports: {
    label: "Open port forwarding",
    run: () => useTunnels.getState().openDialog(null),
  },
  health: {
    label: "Server health",
    run: () => useTabs.getState().openHealth(),
  },
  support: { label: "Support Termly", run: openSupport },
  settings: { label: "Open settings", run: openSettings },
  shortcuts: { label: "Customize shortcuts", run: openShortcuts },
  agents: {
    label: "Open AI agents",
    run: () => useMcp.getState().openConnect(true),
  },
  activity: {
    label: "Show activity",
    run: () => useMcp.getState().togglePanel(true),
  },
  replay: { label: "Replay AI sessions", run: openReplay },
  palette: { label: "Open palette", run: () => openPalette("all") },
  "new-host": {
    label: "Add a host",
    run: () => useHosts.getState().openEditor(null),
  },
  import: { label: "Import", run: () => void importSshConfig() },
};

const KIND: Record<
  ChangeKind,
  { label: TextKey; variant: "default" | "success" | "warning" }
> = {
  new: { label: "New", variant: "default" },
  improved: { label: "Improved", variant: "success" },
  fixed: { label: "Fixed", variant: "warning" },
};

const ORDER: ChangeKind[] = ["new", "improved", "fixed"];

function formatDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(dateLocale(), {
    year: "numeric",
    ...dayMonth(),
  });
}

function summary(r: Release): string {
  return ORDER.map((k) => {
    const n = r.changes.filter((c) => c.kind === k).length;
    return n ? `${n} ${tr(KIND[k].label).toLowerCase()}` : "";
  })
    .filter(Boolean)
    .join(" · ");
}

function ChangeText({ text }: { text: string }) {
  return (
    <>
      {segments(text).map((s, i) =>
        s.type === "bold" ? (
          <strong key={i} className="font-semibold text-foreground">
            {s.value}
          </strong>
        ) : s.type === "code" ? (
          <code
            key={i}
            className="rounded bg-muted px-1 py-px font-mono text-[12px]"
          >
            {s.value}
          </code>
        ) : s.type === "keys" ? (
          <Kbd key={i} className="mx-0.5 align-[1px]">
            {s.value.join(" ")}
          </Kbd>
        ) : (
          <span key={i}>{s.value}</span>
        ),
      )}
    </>
  );
}

function ChangeRow({ change }: { change: Change }) {
  const action = change.tryIt ? TRY_IT[change.tryIt] : undefined;
  return (
    <li className="flex items-start gap-3 py-2">
      <Badge
        variant={KIND[change.kind].variant}
        className="mt-px w-[5.5rem] shrink-0 justify-center"
      >
        {tr(KIND[change.kind].label)}
      </Badge>
      <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-muted-foreground">
        <ChangeText text={change.text} />
      </p>
      {action && (
        <Button
          size="sm"
          variant="outline"
          className="h-6 shrink-0 px-2 text-[11.5px]"
          onClick={action.run}
        >
          <Play className="size-3" /> {tr(action.label)}
        </Button>
      )}
    </li>
  );
}

function ReleaseEntry({
  release,
  open,
  onToggle,
  current,
  latest,
}: {
  release: Release;
  open: boolean;
  onToggle: () => void;
  current: boolean;
  latest: boolean;
}) {
  const changes = [...changesOf(release)].sort(
    (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind),
  );
  return (
    <li className="relative pb-6 pl-8 last:pb-0">
      {/* Timeline dot; the line is drawn by the list. */}
      <span
        className={cn(
          "absolute top-1.5 left-[3px] size-[11px] rounded-full border-2 bg-background",
          current || (latest && !open)
            ? "border-primary"
            : "border-muted-foreground/40",
          current && "bg-primary",
        )}
      />
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="group flex w-full items-center gap-2 text-left"
      >
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <span className="font-mono text-[15px] font-semibold tracking-tight">
          v{release.version}
        </span>
        {current && <Badge variant="success">{tr("Installed")}</Badge>}
        {latest && !current && <Badge>{tr("Latest")}</Badge>}
        <span className="text-xs text-muted-foreground">
          {formatDate(release.date)}
        </span>
        {!open && (
          <span className="ml-auto truncate text-xs text-muted-foreground group-hover:text-foreground">
            {summary(release)}
          </span>
        )}
      </button>
      {open && (
        <ul className="mt-2 ml-6 divide-y divide-dashed rounded-xl border bg-card px-4 py-1">
          {changes.map((c, i) => (
            <ChangeRow key={i} change={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function WhatsNew({ version }: { version: string | null }) {
  const [open, setOpen] = useState<Set<string>>(
    () =>
      new Set([CHANGELOG[0]?.version, version].filter((v): v is string => !!v)),
  );
  const toggle = (v: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-8 pt-10 pb-16">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Sparkles className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">
              {tr("What's new")}
            </h1>
            <p className="text-[13px] text-muted-foreground">
              {version
                ? `${tr("You have Termly {version}.", { version })} `
                : ""}
              {tr("Everything that changed, version by version.")}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void checkForUpdates(true)}
            disabled={!version}
          >
            <RefreshCw /> {tr("Check for updates")}
          </Button>
        </div>

        <ol className="relative mt-8 before:absolute before:top-2 before:bottom-2 before:left-[8px] before:w-px before:bg-border">
          {CHANGELOG.map((r, i) => (
            <ReleaseEntry
              key={r.version}
              release={r}
              open={open.has(r.version)}
              onToggle={() => toggle(r.version)}
              current={r.version === version}
              latest={i === 0}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}
