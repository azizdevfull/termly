import { useMemo, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Activity,
  Bot,
  Columns2,
  FileDown,
  FolderTree,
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
import { openSettings } from "@/components/settings-dialog";
import { NO_AUTOCORRECT } from "@/components/ui/input";
import { Kbd } from "@/components/ui/misc";
import { useHosts } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useMcp } from "@/lib/mcp";
import { runSnippet, useSnippets } from "@/lib/snippets";
import { activeTerminal, useTabs } from "@/lib/tabs";
import { checkForUpdates } from "@/lib/updater";
import { cn } from "@/lib/utils";

type Mode = "all" | "hosts" | "files" | "snippets";

export const usePalette = create<{ open: boolean; mode: Mode }>(() => ({
  open: false,
  mode: "all",
}));

export const openPalette = (mode: Mode = "all") =>
  usePalette.setState({ open: true, mode });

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
            Command palette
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
        label: "Split right",
        keys: "Ctrl Shift D",
        run: () => useTabs.getState().split("row"),
      },
      {
        id: "split-down",
        group: "Actions",
        icon: <Rows2 />,
        label: "Split down",
        keys: "Ctrl Shift E",
        run: () => useTabs.getState().split("column"),
      },
      {
        id: "files",
        group: "Actions",
        icon: <FolderTree />,
        label: "Browse files on this host",
        hint: "sftp upload download",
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
        id: "broadcast",
        group: "Actions",
        icon: <Radio />,
        label: "Toggle broadcast to all panes",
        keys: "Ctrl Shift B",
        run: () => useTabs.getState().toggleBroadcast(),
      },
      {
        id: "snippets",
        group: "Actions",
        icon: <TextCursorInput />,
        label: "Manage snippets",
        run: () => useSnippets.getState().openDialog(true),
      },
      {
        id: "new-host",
        group: "Actions",
        icon: <Plus />,
        label: "New host",
        keys: "Ctrl Shift N",
        run: () => useHosts.getState().openEditor(null),
      },
      {
        id: "import",
        group: "Actions",
        icon: <FileDown />,
        label: "Import SSH config",
        run: () => void importSshConfig(),
      },
      {
        id: "connect",
        group: "Actions",
        icon: <Bot />,
        label: "Connect an AI agent",
        run: () => useMcp.getState().openConnect(true),
      },
      {
        id: "activity",
        group: "Actions",
        icon: <Activity />,
        label: "Show AI activity",
        keys: "Ctrl Shift A",
        run: () => useMcp.getState().togglePanel(true),
      },
      {
        id: "settings",
        group: "Actions",
        icon: <Settings />,
        label: "Settings",
        keys: "Ctrl ,",
        run: openSettings,
      },
      {
        id: "theme",
        group: "Actions",
        icon: <Moon />,
        label: "Toggle light / dark theme",
        run: onToggleTheme,
      },
      {
        id: "whats-new",
        group: "Actions",
        icon: <Sparkles />,
        label: "What's new",
        hint: "changelog release notes",
        run: () => useTabs.getState().openWhatsNew(),
      },
      {
        id: "update",
        group: "Actions",
        icon: <RefreshCw />,
        label: "Check for updates",
        run: () => void checkForUpdates(true),
      },
    ];
    return [...hostItems, ...snippetItems, ...actions];
  }, [hosts, snippets, mode, onToggleTheme]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) =>
      `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(q),
    );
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
              ? "Open a terminal on…"
              : mode === "files"
                ? "Browse files on…"
                : mode === "snippets"
                  ? "Run a snippet in the focused terminal…"
                  : "Search hosts, snippets and actions…"
          }
          className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <Kbd>Esc</Kbd>
      </div>
      <ul className="max-h-[50vh] overflow-y-auto p-1.5">
        {visible.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground">
            {hosts.length === 0 && (mode === "hosts" || mode === "files")
              ? "No hosts yet."
              : "No matches."}
          </li>
        )}
        {visible.map((item, i) => (
          <li key={item.id}>
            {(i === 0 || visible[i - 1].group !== item.group) && (
              <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {item.group}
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
