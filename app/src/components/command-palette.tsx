import { useMemo, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Activity,
  Bot,
  Clapperboard,
  Eye,
  Cable,
  Columns2,
  FileDown,
  FolderTree,
  Heart,
  HeartPulse,
  Keyboard,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Rows2,
  Search,
  Server,
  Settings,
  Sparkles,
  SquareChevronRight,
  TextCursorInput,
} from "lucide-react";
import { create } from "zustand";
import { openReplay } from "@/components/replay-dialog";
import { openSupport } from "@/components/support-dialog";
import { openShortcuts } from "@/components/shortcuts-dialog";
import { openSettings } from "@/components/settings-dialog";
import { NO_AUTOCORRECT } from "@/components/ui/input";
import { Kbd } from "@/components/ui/misc";
import { useHosts } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useMcp } from "@/lib/mcp";
import { toggleShare } from "@/lib/shared-terminals";
import { keysOf, showCombo, type ActionId } from "@/lib/shortcuts";
import { runSnippet, useSnippets } from "@/lib/snippets";
import { activeTerminal, useTabs } from "@/lib/tabs";
import { useTunnels } from "@/lib/tunnels";
import { checkForUpdates } from "@/lib/updater";
import { cn } from "@/lib/utils";
import { fold, tr } from "@/lib/i18n";

type Mode = "all" | "hosts" | "files" | "snippets";

export const usePalette = create<{ open: boolean; mode: Mode }>(() => ({
  open: false,
  mode: "all",
}));

export const openPalette = (mode: Mode = "all") =>
  usePalette.setState({ open: true, mode });

/** The keys of an action as they are now. */
const keys = (id: ActionId) => {
  const first = keysOf(id)[0];
  return first && showCombo(first);
};

interface Item {
  id: string;
  group: "Hosts" | "Snippets" | "Actions";
  icon: ReactNode;
  label: string;
  hint?: string;
  keys?: string;
  run: () => void;
}

export function CommandPalette({
  onToggleTheme,
}: {
  onToggleTheme: () => void;
}) {
  const { open, mode } = usePalette();
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(o) => usePalette.setState({ open: o })}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/35 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-[14vh] left-1/2 z-50 w-full max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <DialogPrimitive.Title className="sr-only">
            {tr("Command palette")}
          </DialogPrimitive.Title>
          {open && (
            <Palette
              mode={mode}
              onToggleTheme={onToggleTheme}
              close={() => usePalette.setState({ open: false })}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Palette({
  mode,
  onToggleTheme,
  close,
}: {
  mode: Mode;
  onToggleTheme: () => void;
  close: () => void;
}) {
  const hosts = useHosts((s) => s.hosts);
  const snippets = useSnippets((s) => s.snippets);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  const items = useMemo(() => {
    const hostItems: Item[] = hosts.map((h) => ({
      id: `host:${h.id}`,
      group: "Hosts",
      icon: <Server />,
      label: h.alias,
      hint: `${h.user}@${h.address}${h.tags.length ? ` · ${h.tags.join(", ")}` : ""}`,
      run: () => useTabs.getState().openTerminal(h),
    }));
    if (mode === "hosts") return hostItems;
    if (mode === "files")
      return hostItems.map((item, i) => ({
        ...item,
        id: `files:${hosts[i].id}`,
        icon: <FolderTree />,
        run: () => useTabs.getState().openFiles(hosts[i]),
      }));
    const snippetItems: Item[] = snippets.map((s) => ({
      id: `snippet:${s.id}`,
      group: "Snippets",
      icon: <SquareChevronRight />,
      label: s.name,
      hint: s.command.split("\n")[0],
      run: () => runSnippet(s),
    }));
    if (mode === "snippets") return snippetItems;
    const actions: Item[] = [
      {
        id: "split-right",
        group: "Actions",
        icon: <Columns2 />,
        label: tr("Split right"),
        keys: keys("splitRight"),
        run: () => useTabs.getState().split("row"),
      },
      {
        id: "split-down",
        group: "Actions",
        icon: <Rows2 />,
        label: tr("Split down"),
        keys: keys("splitDown"),
        run: () => useTabs.getState().split("column"),
      },
      {
        id: "files",
        group: "Actions",
        icon: <FolderTree />,
        label: tr("Browse files on this host"),
        hint: tr("sftp upload download"),
        run: () => {
          const tab = activeTerminal();
          const pane = tab?.panes.find((p) => p.id === tab.focused);
          const host = useHosts
            .getState()
            .hosts.find((h) => h.id === pane?.hostId);
          if (host) useTabs.getState().openFiles(host);
          else openPalette("files");
        },
      },
      {
        id: "health",
        group: "Actions",
        icon: <HeartPulse />,
        label: tr("Server health"),
        hint: tr("dashboard cpu memory disk services"),
        run: () => useTabs.getState().openHealth(),
      },
      {
        id: "ports",
        group: "Actions",
        icon: <Cable />,
        label: tr("Port forwarding"),
        hint: tr("tunnel mysql redis socks proxy"),
        run: () => useTunnels.getState().openDialog(null),
      },
      {
        id: "broadcast",
        group: "Actions",
        icon: <Radio />,
        label: tr("Toggle broadcast to all panes"),
        keys: keys("broadcast"),
        run: () => useTabs.getState().toggleBroadcast(),
      },
      {
        id: "snippets",
        group: "Actions",
        icon: <TextCursorInput />,
        label: tr("Manage snippets"),
        run: () => useSnippets.getState().openDialog(true),
      },
      {
        id: "new-host",
        group: "Actions",
        icon: <Plus />,
        label: tr("New host"),
        keys: keys("newHost"),
        run: () => useHosts.getState().openEditor(null),
      },
      {
        id: "import",
        group: "Actions",
        icon: <FileDown />,
        label: tr("Import SSH config"),
        run: () => void importSshConfig(),
      },
      {
        id: "connect",
        group: "Actions",
        icon: <Bot />,
        label: tr("Connect an AI agent"),
        run: () => useMcp.getState().openConnect(true),
      },
      {
        id: "activity",
        group: "Actions",
        icon: <Activity />,
        label: tr("Show AI activity"),
        keys: keys("activity"),
        run: () => useMcp.getState().togglePanel(true),
      },
      {
        id: "replay",
        group: "Actions",
        icon: <Clapperboard />,
        label: tr("Replay AI sessions"),
        hint: tr("recording share html"),
        run: openReplay,
      },
      {
        id: "share",
        group: "Actions",
        icon: <Eye />,
        label: tr("Share terminal with AI"),
        keys: keys("share"),
        run: toggleShare,
      },
      {
        id: "settings",
        group: "Actions",
        icon: <Settings />,
        label: tr("Settings"),
        keys: keys("settings"),
        run: openSettings,
      },
      {
        id: "shortcuts",
        group: "Actions",
        icon: <Keyboard />,
        label: tr("Customize shortcuts"),
        hint: tr("keys hotkeys copy paste"),
        run: openShortcuts,
      },
      {
        id: "theme",
        group: "Actions",
        icon: <Moon />,
        label: tr("Toggle light / dark theme"),
        run: onToggleTheme,
      },
      {
        id: "whats-new",
        group: "Actions",
        icon: <Sparkles />,
        label: tr("What's new"),
        hint: tr("changelog release notes"),
        run: () => useTabs.getState().openWhatsNew(),
      },
      {
        id: "update",
        group: "Actions",
        icon: <RefreshCw />,
        label: tr("Check for updates"),
        run: () => void checkForUpdates(true),
      },
      {
        id: "support",
        group: "Actions",
        icon: <Heart />,
        label: tr("Support Termly"),
        hint: tr("github star author"),
        run: openSupport,
      },
    ];
    return [...hostItems, ...snippetItems, ...actions];
  }, [hosts, snippets, mode, onToggleTheme]);

  const visible = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return items;
    return items.filter((i) => fold(`${i.label} ${i.hint ?? ""}`).includes(q));
  }, [items, query]);

  const active = Math.min(index, Math.max(0, visible.length - 1));
  const choose = (item: Item | undefined) => {
    if (!item) return;
    close();
    item.run();
  };

  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setIndex((active + 1) % Math.max(1, visible.length));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setIndex((active - 1 + visible.length) % Math.max(1, visible.length));
        } else if (e.key === "Enter") {
          e.preventDefault();
          choose(visible[active]);
        }
      }}
    >
      <div className="flex items-center gap-2 border-b px-3">
        <Search className="size-4 text-muted-foreground" />
        <input
          autoFocus
          {...NO_AUTOCORRECT}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          placeholder={
            mode === "hosts"
              ? tr("Open a terminal on…")
              : mode === "files"
                ? tr("Browse files on…")
                : mode === "snippets"
                  ? tr("Run a snippet in the focused terminal…")
                  : tr("Search hosts, snippets and actions…")
          }
          className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <Kbd>Esc</Kbd>
      </div>
      <ul className="max-h-[50vh] overflow-y-auto p-1.5">
        {visible.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground">
            {hosts.length === 0 && (mode === "hosts" || mode === "files")
              ? tr("No hosts yet.")
              : tr("No matches.")}
          </li>
        )}
        {visible.map((item, i) => (
          <li key={item.id}>
            {(i === 0 || visible[i - 1].group !== item.group) && (
              <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {tr(item.group)}
              </p>
            )}
            <button
              type="button"
              onMouseMove={() => setIndex(i)}
              onClick={() => choose(item)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] [&_svg]:size-4 [&_svg]:text-muted-foreground",
                i === active && "bg-accent",
              )}
            >
              {item.icon}
              <span className="font-medium">{item.label}</span>
              {item.hint && (
                <span className="truncate font-mono text-[11.5px] text-muted-foreground">
                  {item.hint}
                </span>
              )}
              {item.keys && <Kbd className="ml-auto">{item.keys}</Kbd>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
