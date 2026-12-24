import { useMemo, useState, type DragEvent } from "react";
import {
  ChevronRight,
  FileDown,
  Folder,
  FolderInput,
  FolderTree,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plug,
  Plus,
  Search,
  Server,
  SquareTerminal,
  Trash2,
  Columns2,
} from "lucide-react";
import { toast } from "sonner";
import { confirmDestructive } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/misc";
import {
  askFolderName,
  folderNames,
  moveTo,
  newFolder,
  removeFolder,
  renameFolder,
  useFolders,
  without,
} from "@/lib/folders";
import { authLabel, useHosts, type Host } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";

const PERMISSION_DOT: Record<Host["permission"], string> = {
  "read-only": "bg-success",
  ask: "bg-warning",
  auto: "bg-destructive",
};

async function deleteHost(host: Host) {
  const ok = await confirmDestructive({
    title: `Delete ${host.alias}?`,
    description:
      "The host and its saved password or passphrase are removed from this computer. The server itself is not touched.",
    confirm: "Delete",
  });
  if (!ok) return;
  try {
    await useHosts.getState().remove(host.id);
    toast.success(`Deleted ${host.alias}`);
  } catch (e) {
    toast.error("Could not delete host", { description: String(e) });
  }
}

/** Drag data type of a host row (its id). */
const DRAG_HOST = "application/x-termly-host";

/** Lets host rows be dropped onto a folder, or the top level with null. */
function useDropTarget(folder: string | null) {
  const [over, setOver] = useState(false);
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_HOST);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOver(false);
      },
      onDrop: (e: DragEvent) => {
        const id = e.dataTransfer.getData(DRAG_HOST);
        setOver(false);
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        const h = useHosts.getState().hosts.find((x) => x.id === id);
        if (h && (h.folder ?? null) !== folder) void moveTo([id], folder);
      },
    },
  };
}

function MoveMenu({ host }: { host: Host }) {
  const hosts = useHosts((s) => s.hosts);
  const empty = useFolders((s) => s.empty);
  const folders = folderNames(hosts, empty).filter((f) => f !== host.folder);
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <FolderInput /> Move to folder
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="min-w-40">
        {folders.map((f) => (
          <ContextMenuItem key={f} onSelect={() => void moveTo([host.id], f)}>
            <Folder /> {f}
          </ContextMenuItem>
        ))}
        {folders.length > 0 && <ContextMenuSeparator />}
        <ContextMenuItem
          onSelect={() =>
            void askFolderName("New folder").then((name) =>
              name ? moveTo([host.id], name) : undefined,
            )
          }
        >
          <FolderPlus /> New folder…
        </ContextMenuItem>
        {host.folder && (
          <ContextMenuItem onSelect={() => void moveTo([host.id], null)}>
            <FolderMinus /> Remove from folder
          </ContextMenuItem>
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function HostRow({ host, nested }: { host: Host; nested?: boolean }) {
  const { openEditor } = useHosts.getState();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_HOST, host.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDoubleClick={() => useTabs.getState().openTerminal(host)}
          className={cn(
            "group flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-accent/60",
            nested && "pl-6",
          )}
        >
          <span className="relative flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
            <Server className="size-3.5 text-muted-foreground" />
            <Tooltip content={`Agent access: ${host.permission}`} side="right">
              <span
                className={cn(
                  "absolute -right-0.5 -bottom-0.5 size-2 rounded-full border-2 border-sidebar",
                  PERMISSION_DOT[host.permission],
                )}
              />
            </Tooltip>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{host.alias}</span>
            <span className="block truncate font-mono text-[11px] text-muted-foreground">
              {host.user}@{host.address}
              {host.port !== 22 && `:${host.port}`} · {authLabel(host.auth)}
            </span>
          </span>
          <span className="hidden items-center group-hover:flex">
            <Tooltip content="Open terminal">
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={() => useTabs.getState().openTerminal(host)}
                aria-label={`Open terminal on ${host.alias}`}
              >
                <SquareTerminal />
              </Button>
            </Tooltip>
            <Tooltip content="Browse files (SFTP)">
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={() => useTabs.getState().openFiles(host)}
                aria-label={`Browse files on ${host.alias}`}
              >
                <FolderTree />
              </Button>
            </Tooltip>
            <Tooltip content="Test connection">
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={() => openEditor(host, true)}
                aria-label={`Test ${host.alias}`}
              >
                <Plug />
              </Button>
            </Tooltip>
            <Tooltip content="Edit">
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={() => openEditor(host)}
                aria-label={`Edit ${host.alias}`}
              >
                <Pencil />
              </Button>
            </Tooltip>
            <Tooltip content="Delete">
              <Button
                size="icon-xs"
                variant="ghost"
                onClick={() => void deleteHost(host)}
                aria-label={`Delete ${host.alias}`}
                className="hover:text-destructive"
              >
                <Trash2 />
              </Button>
            </Tooltip>
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => useTabs.getState().openTerminal(host)}>
          <SquareTerminal /> Open terminal
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => useTabs.getState().split("row", host)}>
          <Columns2 /> Open in split
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => useTabs.getState().openFiles(host)}>
          <FolderTree /> Browse files
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => openEditor(host, true)}>
          <Plug /> Test connection
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => openEditor(host)}>
          <Pencil /> Edit…
        </ContextMenuItem>
        <MoveMenu host={host} />
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          onSelect={() => void deleteHost(host)}
        >
          <Trash2 /> Delete…
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function FolderNode({
  name,
  hosts,
  filtering,
}: {
  name: string;
  hosts: Host[];
  filtering: boolean;
}) {
  const collapsed = useFolders((s) => s.collapsed.includes(name));
  const { over, props } = useDropTarget(name);
  // While filtering, closed folders open so matches are visible.
  const open = !collapsed || filtering;
  const toggle = () =>
    useFolders.setState((s) => ({
      collapsed: collapsed
        ? without(s.collapsed, name)
        : [...s.collapsed, name],
    }));

  return (
    <div
      {...props}
      className={cn(
        "rounded-md",
        over && "bg-primary/10 ring-1 ring-primary/50 ring-inset",
      )}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            role="button"
            tabIndex={0}
            onClick={toggle}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggle()}
            className="group flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-[13px] select-none hover:bg-accent/60"
          >
            <ChevronRight
              className={cn(
                "size-3.5 text-muted-foreground transition-transform",
                open && "rotate-90",
              )}
            />
            {open ? (
              <FolderOpen className="size-4 text-amber-500" />
            ) : (
              <Folder className="size-4 text-amber-500" />
            )}
            <span className="truncate font-semibold">{name}</span>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {hosts.length || ""}
            </span>
            <span className="ml-auto hidden group-hover:flex">
              <Tooltip content="New host in this folder">
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`New host in ${name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    useHosts.getState().newHostIn(name);
                  }}
                >
                  <Plus />
                </Button>
              </Tooltip>
            </span>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={() => useHosts.getState().newHostIn(name)}>
            <Plus /> New host here…
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => void renameFolder(name)}>
            <Pencil /> Rename folder…
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => void removeFolder(name)}>
            <FolderMinus /> Remove folder
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {open && (
        <div>
          {hosts.map((h) => (
            <HostRow key={h.id} host={h} nested />
          ))}
          {hosts.length === 0 && (
            <p className="py-1 pl-9 text-[12px] text-muted-foreground">
              Drag hosts here
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function HostsPanel() {
  const hosts = useHosts((s) => s.hosts);
  const { openEditor } = useHosts.getState();
  const [filter, setFilter] = useState("");
  const empty = useFolders((s) => s.empty);
  const root = useDropTarget(null);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return hosts;
    return hosts.filter((h) =>
      [h.alias, h.address, h.user, h.folder ?? "", ...h.tags].some((v) =>
        v.toLowerCase().includes(q),
      ),
    );
  }, [hosts, filter]);

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Hosts {hosts.length > 0 && `· ${hosts.length}`}
        </span>
        <span className="flex items-center">
          <Tooltip content="Import ~/.ssh/config">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => void importSshConfig()}
              aria-label="Import SSH config"
            >
              <FileDown />
            </Button>
          </Tooltip>
          <Tooltip content="New folder">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => void newFolder()}
              aria-label="New folder"
            >
              <FolderPlus />
            </Button>
          </Tooltip>
          <Tooltip content="New host">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => openEditor(null)}
              aria-label="New host"
            >
              <Plus />
            </Button>
          </Tooltip>
        </span>
      </div>

      {hosts.length > 0 && (
        <div className="p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter hosts"
              className="h-7 pl-7"
            />
          </div>
        </div>
      )}

      {hosts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-10 text-center">
          <span className="flex size-9 items-center justify-center rounded-lg bg-muted">
            <Server className="size-4 text-muted-foreground" />
          </span>
          <p className="font-medium">No hosts yet</p>
          <p className="text-xs text-muted-foreground">
            Add a server or import your{" "}
            <span className="font-mono">~/.ssh/config</span>.
          </p>
          <Button size="sm" className="mt-2" onClick={() => openEditor(null)}>
            <Plus /> New host
          </Button>
        </div>
      ) : (
        <div
          {...root.props}
          className={cn(
            "min-h-0 flex-1 overflow-y-auto px-2 pb-2",
            root.over && "bg-primary/5",
          )}
        >
          {folderNames(hosts, empty).map((name) => {
            const inside = shown.filter((h) => h.folder === name);
            if (filter.trim() && inside.length === 0) return null;
            return (
              <FolderNode
                key={name}
                name={name}
                hosts={inside}
                filtering={!!filter.trim()}
              />
            );
          })}
          {shown
            .filter((h) => !h.folder)
            .map((h) => (
              <HostRow key={h.id} host={h} />
            ))}
          {shown.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              No hosts match “{filter}”
            </p>
          )}
        </div>
      )}
    </div>
  );
}
