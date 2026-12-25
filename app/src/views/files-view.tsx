import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from "react";
import {
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Eye,
  EyeOff,
  File,
  FileSymlink,
  FilePen,
  Folder,
  FolderPlus,
  FolderSymlink,
  Home,
  Laptop,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCw,
  Server,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ask } from "@/components/ask-dialog";
import { confirmDestructive } from "@/components/confirm-dialog";
import { TestResult } from "@/components/test-result";
import { Button } from "@/components/ui/button";
import { Input, NO_AUTOCORRECT } from "@/components/ui/input";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/misc";
import {
  cancelTransfer,
  closeSftp,
  formatDate,
  formatMode,
  formatSize,
  isLost,
  localOps,
  openSftp,
  remoteOps,
  startTransfer,
  useTransfers,
  type Entry,
  type FileOps,
  type Listing,
  type Side,
  type Transfer,
} from "@/lib/files";
import { loadEditor, readText } from "@/lib/editor";
import { useHosts } from "@/lib/hosts";
import type { OpenFailure } from "@/lib/sessions";
import { useTabs, type FilesTab } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { tr, trError } from "@/lib/i18n";

/** Drag data type of file rows: `{ tabId, side, dir, names }`. */
const DRAG_FILES = "application/x-termly-files";

interface DragData {
  tabId: string;
  side: Side;
  dir: string;
  names: string[];
}

const other = (side: Side): Side => (side === "local" ? "remote" : "local");

/** `dir` + `name` with the folder's own separator. */
function join(dir: string, name: string): string {
  if (dir.endsWith("/") || dir.endsWith("\\")) return dir + name;
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir + sep + name;
}

const HIDDEN_KEY = "termly.files.showHidden";

function useShowHidden(): [boolean, (v: boolean) => void] {
  const [show, setShow] = useState(
    () => localStorage.getItem(HIDDEN_KEY) === "1",
  );
  return [
    show,
    (v) => {
      setShow(v);
      try {
        localStorage.setItem(HIDDEN_KEY, v ? "1" : "0");
      } catch {
        // Only this session remembers it.
      }
    },
  ];
}

// ---- One pane --------------------------------------------------------------

export interface PaneHandle {
  path: () => string | null;
  entries: () => Entry[];
  refresh: () => Promise<void>;
}

function EntryIcon({ entry }: { entry: Entry }) {
  const cls = "size-4 shrink-0";
  if (entry.kind === "dir")
    return entry.link ? (
      <FolderSymlink className={cn(cls, "text-amber-500")} />
    ) : (
      <Folder className={cn(cls, "text-amber-500")} />
    );
  return entry.link ? (
    <FileSymlink className={cn(cls, "text-muted-foreground")} />
  ) : (
    <File className={cn(cls, "text-muted-foreground")} />
  );
}

function FilePane({
  ref,
  tabId,
  side,
  title,
  ops,
  startPath = null,
  onTransfer,
  onEdit,
  onLost,
}: {
  ref: Ref<PaneHandle>;
  tabId: string;
  side: Side;
  title: string;
  ops: FileOps;
  /** Folder shown first; the home folder when null. */
  startPath?: string | null;
  /** Copies `names` from `dir` on this side into `to` (default: the other pane's folder). */
  onTransfer: (from: Side, dir: string, names: string[], to?: string) => void;
  /** Opens a text file of this side in the editor. */
  onEdit: (path: string, name: string) => Promise<void>;
  onLost?: () => void;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [showHidden, setShowHidden] = useShowHidden();
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  /** File being read for the editor. */
  const [opening, setOpening] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** Folder the newest request asked for; older answers are dropped. */
  const wanted = useRef<string | null>(null);

  const load = useCallback(
    async (path: string | null, keepSelection = false) => {
      wanted.current = path;
      setLoading(true);
      try {
        const l = await ops.list(path);
        if (wanted.current !== path) return;
        setListing(l);
        setPathInput(l.path);
        setError(null);
        if (!keepSelection) {
          setSelected(new Set());
          anchor.current = null;
        }
      } catch (e) {
        if (wanted.current !== path) return;
        if (isLost(e)) onLost?.();
        setError(trError(e));
        setPathInput(listing?.path ?? path ?? "");
      } finally {
        if (wanted.current === path) setLoading(false);
      }
    },
    // `listing` is only read for the error fallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ops, onLost],
  );

  const start = useRef(startPath);
  useEffect(() => {
    void load(start.current);
  }, [load]);

  const refresh = useCallback(
    () => load(listing?.path ?? null, true),
    [load, listing?.path],
  );

  useImperativeHandle(
    ref,
    () => ({
      path: () => listing?.path ?? null,
      entries: () => listing?.entries ?? [],
      refresh,
    }),
    [listing, refresh],
  );

  const entries = useMemo(
    () =>
      (listing?.entries ?? []).filter(
        (e) => showHidden || !e.name.startsWith("."),
      ),
    [listing, showHidden],
  );
  const dir = listing?.path ?? "";
  const names = [...selected].filter((n) => entries.some((e) => e.name === n));

  const sendLabel = side === "local" ? tr("Upload") : tr("Download");
  const sendMany = side === "local" ? "Upload {n} items" : "Download {n} items";

  const fail = (what: string) => (e: unknown) => {
    if (isLost(e)) onLost?.();
    toast.error(what, { description: trError(e) });
  };

  const edit = async (name: string) => {
    if (opening) return;
    setOpening(name);
    try {
      await onEdit(join(dir, name), name);
    } catch (e) {
      if (isLost(e)) {
        fail(tr("Could not open the file"))(e);
        return;
      }
      // Too large, not text, …: copying it over still works.
      toast.error(tr("Could not open {name}", { name }), {
        description: trError(e),
        action: {
          label: sendLabel,
          onClick: () => onTransfer(side, dir, [name]),
        },
      });
    } finally {
      setOpening(null);
    }
  };

  const open = (entry: Entry) => {
    if (entry.kind === "dir") void load(join(dir, entry.name));
    else void edit(entry.name);
  };

  const up = () => listing?.parent && void load(listing.parent);

  const newFolder = async () => {
    if (!listing) return;
    const name = await ask({
      title: tr("New folder"),
      description: tr("In {path}", { path: dir }),
      confirm: tr("Create"),
      input: { placeholder: tr("Folder name") },
    });
    if (!name) return;
    await ops
      .mkdir(dir, name)
      .then(() => load(dir))
      .then(() => setSelected(new Set([name])))
      .catch(fail(tr("Could not create the folder")));
  };

  const rename = async (from: string) => {
    const to = await ask({
      title: tr("Rename {name}", { name: from }),
      confirm: tr("Rename"),
      input: { initial: from },
    });
    if (!to || to === from) return;
    await ops
      .rename(dir, from, to)
      .then(() => load(dir))
      .then(() => setSelected(new Set([to])))
      .catch(fail(tr("Could not rename")));
  };

  const remove = async (list: string[]) => {
    if (!list.length) return;
    const where = side === "local" ? tr("this computer") : title;
    const ok = await confirmDestructive({
      title:
        list.length === 1
          ? tr("Delete {name}?", { name: list[0] })
          : tr("Delete {n} items?", { n: list.length }),
      description: tr(
        "They are removed from {where} for good, folders with everything inside. This cannot be undone.",
        { where },
      ),
      confirm: tr("Delete"),
    });
    if (!ok) return;
    await ops
      .remove(dir, list)
      .then(() => load(dir))
      .catch(fail(tr("Could not delete")));
  };

  const click = (e: MouseEvent, entry: Entry) => {
    listRef.current?.focus();
    const name = entry.name;
    if (e.shiftKey && anchor.current) {
      const a = entries.findIndex((x) => x.name === anchor.current);
      const b = entries.findIndex((x) => x.name === name);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set(entries.slice(lo, hi + 1).map((x) => x.name)));
      return;
    }
    anchor.current = name;
    if (e.ctrlKey || e.metaKey) {
      setSelected((s) => {
        const next = new Set(s);
        if (next.has(name)) next.delete(name);
        else next.add(name);
        return next;
      });
    } else setSelected(new Set([name]));
  };

  const moveCursor = (step: number, extend: boolean) => {
    if (!entries.length) return;
    const current = anchor.current
      ? entries.findIndex((x) => x.name === anchor.current)
      : -1;
    const i = Math.min(entries.length - 1, Math.max(0, current + step));
    const name = entries[i].name;
    anchor.current = name;
    setSelected((s) => (extend ? new Set([...s, name]) : new Set([name])));
    listRef.current
      ?.querySelector(`[data-name="${CSS.escape(name)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.target !== listRef.current) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "ArrowDown") moveCursor(1, e.shiftKey);
    else if (e.key === "ArrowUp") moveCursor(-1, e.shiftKey);
    else if (e.key === "Enter" && names.length === 1) {
      const entry = entries.find((x) => x.name === names[0]);
      if (entry) open(entry);
    } else if (e.key === "Backspace" || (e.altKey && e.key === "ArrowUp")) up();
    else if (e.key === "Delete") void remove(names);
    else if (e.key === "F2" && names.length === 1) void rename(names[0]);
    else if (e.key === "F5") void refresh();
    else if (mod && e.key.toLowerCase() === "a")
      setSelected(new Set(entries.map((x) => x.name)));
    else if (e.key === "Escape") setSelected(new Set());
    else return;
    e.preventDefault();
  };

  // ---- Drag and drop ----

  const dragStart = (e: DragEvent, entry: Entry) => {
    const list = selected.has(entry.name) ? names : [entry.name];
    if (!selected.has(entry.name)) setSelected(new Set([entry.name]));
    const data: DragData = { tabId, side, dir, names: list };
    e.dataTransfer.setData(DRAG_FILES, JSON.stringify(data));
    e.dataTransfer.effectAllowed = "copy";
  };

  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_FILES);

  const dragOver = (e: DragEvent, folder: string | null) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    setDropTarget(folder ?? "");
  };

  const drop = (e: DragEvent, folder: string | null) => {
    setDropTarget(null);
    if (!accepts(e) || !listing) return;
    e.preventDefault();
    e.stopPropagation();
    let data: DragData;
    try {
      data = JSON.parse(e.dataTransfer.getData(DRAG_FILES)) as DragData;
    } catch {
      return;
    }
    // Moving within one side is not supported; only copies across.
    if (data.tabId !== tabId || data.side === side) return;
    onTransfer(
      data.side,
      data.dir,
      data.names,
      folder ? join(dir, folder) : dir,
    );
  };

  const selectedSize = entries
    .filter((e) => selected.has(e.name) && e.kind === "file")
    .reduce((n, e) => n + e.size, 0);
  const SendIcon = side === "local" ? ArrowUpFromLine : ArrowDownToLine;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-sidebar px-2.5">
        {side === "local" ? (
          <Laptop className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <Server className="size-3.5 shrink-0 text-emerald-500" />
        )}
        <span className="truncate text-[12px] font-semibold">{title}</span>
        <span className="ml-auto flex shrink-0 items-center">
          <Tooltip content={tr("Up one folder")} shortcut="Backspace">
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={!listing?.parent}
              onClick={up}
              aria-label={tr("Up one folder")}
            >
              <ArrowUp />
            </Button>
          </Tooltip>
          <Tooltip content={tr("Home folder")}>
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => void load(null)}
              aria-label={tr("Home folder")}
            >
              <Home />
            </Button>
          </Tooltip>
          <Tooltip content={tr("Refresh")} shortcut="F5">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => void refresh()}
              aria-label={tr("Refresh")}
            >
              <RefreshCw className={cn(loading && "animate-spin")} />
            </Button>
          </Tooltip>
          <Tooltip content={tr("New folder")}>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={!listing}
              onClick={() => void newFolder()}
              aria-label={tr("New folder")}
            >
              <FolderPlus />
            </Button>
          </Tooltip>
          <Tooltip
            content={showHidden ? tr("Hide dotfiles") : tr("Show dotfiles")}
          >
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => setShowHidden(!showHidden)}
              aria-label={
                showHidden ? tr("Hide dotfiles") : tr("Show dotfiles")
              }
              aria-pressed={showHidden}
            >
              {showHidden ? <Eye /> : <EyeOff />}
            </Button>
          </Tooltip>
        </span>
      </div>

      <div className="shrink-0 border-b p-1.5">
        <Input
          {...NO_AUTOCORRECT}
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && pathInput.trim())
              void load(pathInput.trim());
            if (e.key === "Escape") setPathInput(dir);
          }}
          onBlur={() => setPathInput(dir)}
          aria-label={tr("{name} path", { name: title })}
          className="h-7 font-mono text-[12px]"
        />
      </div>

      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_5.5rem_8.5rem] gap-2 border-b px-3 py-1 text-[11px] font-medium text-muted-foreground">
        <span>{tr("Name")}</span>
        <span className="text-right">{tr("Size")}</span>
        <span>{tr("Modified")}</span>
      </div>

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={listRef}
            tabIndex={0}
            role="listbox"
            aria-multiselectable
            aria-label={tr("Files on {name}", { name: title })}
            onKeyDown={onKey}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelected(new Set());
            }}
            onDragOver={(e) => dragOver(e, null)}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                setDropTarget(null);
            }}
            onDrop={(e) => drop(e, null)}
            className={cn(
              "relative min-h-0 flex-1 overflow-y-auto py-0.5 outline-none",
              dropTarget === "" &&
                "bg-primary/8 ring-2 ring-primary/50 ring-inset",
            )}
          >
            {error && (
              <div className="m-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                {error}
              </div>
            )}
            {!error && listing && entries.length === 0 && (
              <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                {listing.entries.length
                  ? tr("Only dotfiles here")
                  : tr("This folder is empty")}
                <br />
                {tr("Drag files here from the other side.")}
              </p>
            )}
            {entries.map((entry) => {
              const isSel = selected.has(entry.name);
              const isDir = entry.kind === "dir";
              return (
                <div
                  key={entry.name}
                  data-name={entry.name}
                  role="option"
                  aria-selected={isSel}
                  draggable
                  onDragStart={(e) => dragStart(e, entry)}
                  onDragOver={
                    isDir ? (e) => dragOver(e, entry.name) : undefined
                  }
                  onDrop={isDir ? (e) => drop(e, entry.name) : undefined}
                  onMouseDown={(e) => {
                    if (e.button === 2 && !isSel)
                      setSelected(new Set([entry.name]));
                  }}
                  onClick={(e) => click(e, entry)}
                  onDoubleClick={() => open(entry)}
                  title={
                    entry.mode !== null
                      ? `${entry.name}  ${formatMode(entry.mode)}`
                      : entry.name
                  }
                  className={cn(
                    "mx-1 grid cursor-default grid-cols-[minmax(0,1fr)_5.5rem_8.5rem] items-center gap-2 rounded px-2 py-[3px] text-[13px] select-none",
                    isSel ? "bg-primary/15" : "hover:bg-accent/60",
                    dropTarget === entry.name &&
                      "bg-primary/20 ring-1 ring-primary/60 ring-inset",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {opening === entry.name ? (
                      <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
                    ) : (
                      <EntryIcon entry={entry} />
                    )}
                    <span className="truncate">{entry.name}</span>
                  </span>
                  <span className="text-right text-[12px] text-muted-foreground tabular-nums">
                    {entry.kind === "file" ? formatSize(entry.size) : ""}
                  </span>
                  <span className="truncate text-[12px] text-muted-foreground tabular-nums">
                    {formatDate(entry.modified)}
                  </span>
                </div>
              );
            })}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="min-w-48">
          {names.length > 0 ? (
            <>
              {names.length === 1 &&
                entries.find((x) => x.name === names[0])?.kind === "dir" && (
                  <ContextMenuItem
                    onSelect={() => void load(join(dir, names[0]))}
                  >
                    <Folder /> {tr("Open")}
                  </ContextMenuItem>
                )}
              {names.length === 1 &&
                entries.find((x) => x.name === names[0])?.kind === "file" && (
                  <ContextMenuItem
                    shortcut="Enter"
                    onSelect={() => void edit(names[0])}
                  >
                    <FilePen /> {tr("Edit")}
                  </ContextMenuItem>
                )}
              <ContextMenuItem onSelect={() => onTransfer(side, dir, names)}>
                <SendIcon />{" "}
                {names.length > 1
                  ? tr(sendMany, { n: names.length })
                  : sendLabel}
              </ContextMenuItem>
              {names.length === 1 && (
                <ContextMenuItem
                  shortcut="F2"
                  onSelect={() => void rename(names[0])}
                >
                  <Pencil /> {tr("Rename…")}
                </ContextMenuItem>
              )}
              <ContextMenuSeparator />
              <ContextMenuItem
                variant="destructive"
                shortcut="Del"
                onSelect={() => void remove(names)}
              >
                <Trash2 /> {tr("Delete…")}
              </ContextMenuItem>
            </>
          ) : (
            <>
              <ContextMenuItem onSelect={() => void newFolder()}>
                <FolderPlus /> {tr("New folder…")}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void refresh()}>
                <RefreshCw /> {tr("Refresh")}
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      <div className="flex h-6 shrink-0 items-center gap-2 border-t px-3 text-[11px] text-muted-foreground">
        <span>
          {tr(entries.length === 1 ? "{n} item" : "{n} items", {
            n: entries.length,
          })}
        </span>
        {names.length > 0 && (
          <span>
            · {tr("{n} selected", { n: names.length })}
            {selectedSize > 0 && ` (${formatSize(selectedSize)})`}
          </span>
        )}
        {names.length > 0 && (
          <button
            type="button"
            onClick={() => onTransfer(side, dir, names)}
            className="ml-auto flex items-center gap-1 text-primary hover:underline"
          >
            <SendIcon className="size-3" /> {sendLabel}
          </button>
        )}
      </div>
    </div>
  );
}

// ---- Transfers -------------------------------------------------------------

function speed(t: Transfer): string {
  const secs = ((t.endedAt ?? Date.now()) - t.startedAt) / 1000;
  return secs > 0.5 ? `${formatSize(t.done / secs)}/s` : "";
}

function TransferRow({ t }: { t: Transfer }) {
  const pct = t.total ? Math.min(100, (t.done / t.total) * 100) : 0;
  const Icon = t.direction === "upload" ? ArrowUpFromLine : ArrowDownToLine;
  return (
    <div className="flex items-center gap-3 px-3 py-1.5 text-[12px]">
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          t.state === "failed"
            ? "text-destructive"
            : t.state === "done"
              ? "text-success"
              : "text-muted-foreground",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate font-medium">{t.label}</span>
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            → {t.to}
          </span>
          <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
            {t.state === "running" &&
              `${formatSize(t.done)} / ${formatSize(t.total)} ${speed(t)}`}
            {t.state === "done" && `${formatSize(t.done)} · ${tr("done")}`}
            {t.state === "cancelled" && tr("cancelled")}
          </span>
        </div>
        {t.state === "running" && (
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
        {t.state === "failed" && (
          <p
            className="truncate text-[11.5px] text-destructive"
            title={t.error && trError(t.error)}
          >
            {t.error && trError(t.error)}
          </p>
        )}
      </div>
      {t.state === "running" && (
        <Tooltip content={tr("Cancel")}>
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => void cancelTransfer(t.id)}
            aria-label={tr("Cancel {name}", { name: t.label })}
          >
            <X />
          </Button>
        </Tooltip>
      )}
    </div>
  );
}

function Transfers({ tabId }: { tabId: string }) {
  const all = useTransfers((s) => s.transfers);
  const mine = all.filter((t) => t.tabId === tabId);
  const running = mine.some((t) => t.state === "running");
  // Re-render once a second so speed stays current.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (!mine.length) return null;
  const finished = mine.some((t) => t.state !== "running");
  return (
    <div className="flex max-h-44 shrink-0 flex-col border-t bg-sidebar">
      <div className="flex h-7 shrink-0 items-center px-3 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        {tr("Transfers")}
        {finished && (
          <button
            type="button"
            onClick={() => useTransfers.getState().clearFinished(tabId)}
            className="ml-auto font-normal tracking-normal normal-case hover:text-foreground"
          >
            {tr("Clear finished")}
          </button>
        )}
      </div>
      <div className="min-h-0 overflow-y-auto pb-1">
        {[...mine].reverse().map((t) => (
          <TransferRow key={t.id} t={t} />
        ))}
      </div>
    </div>
  );
}

// ---- The tab ---------------------------------------------------------------

type Phase =
  | { state: "connecting" }
  | { state: "open"; sftpId: string }
  | { state: "failed"; failure: OpenFailure }
  | { state: "lost" };

export function FilesView({ tab }: { tab: FilesTab }) {
  const [phase, setPhase] = useState<Phase>({ state: "connecting" });
  const [attempt, setAttempt] = useState(0);
  const acceptRef = useRef<{ fingerprint: string; replace: boolean }>(
    undefined,
  );
  const localPane = useRef<PaneHandle>(null);
  const remotePane = useRef<PaneHandle>(null);
  const pane = (side: Side) =>
    (side === "local" ? localPane : remotePane).current;
  const sftpId = phase.state === "open" ? phase.sftpId : null;

  useEffect(() => {
    let disposed = false;
    let opened: string | null = null;
    const approval = acceptRef.current;
    acceptRef.current = undefined;
    openSftp({
      hostId: tab.hostId,
      acceptFingerprint: approval?.fingerprint,
      replaceKey: approval?.replace,
    })
      .then((o) => {
        if (disposed) {
          void closeSftp(o.sftpId);
          return;
        }
        opened = o.sftpId;
        setPhase({ state: "open", sftpId: o.sftpId });
      })
      .catch((failure: OpenFailure) => {
        if (!disposed) setPhase({ state: "failed", failure });
      });
    return () => {
      disposed = true;
      if (opened) void closeSftp(opened);
    };
  }, [tab.hostId, attempt]);

  const reconnect = (fingerprint?: string, replace = false) => {
    acceptRef.current = fingerprint ? { fingerprint, replace } : undefined;
    setPhase({ state: "connecting" });
    setAttempt((a) => a + 1);
  };

  /** Remote folder to come back to after a reconnect. */
  const [lastRemote, setLastRemote] = useState<string | null>(null);
  const onLost = useCallback(() => {
    const path = remotePane.current?.path();
    if (path) setLastRemote(path);
    setPhase({ state: "lost" });
  }, []);
  const remote = useMemo(() => (sftpId ? remoteOps(sftpId) : null), [sftpId]);

  const transfer = async (
    from: Side,
    dir: string,
    names: string[],
    to?: string,
  ) => {
    if (!sftpId || !names.length) return;
    const destSide = other(from);
    const dest = pane(destSide);
    const toDir = to ?? dest?.path();
    if (!toDir) {
      toast.error(
        destSide === "local"
          ? tr("Open a folder on this computer first")
          : tr("Open a folder on {name} first", { name: tab.title }),
      );
      return;
    }
    // Ask before replacing anything already there.
    let existing: Entry[];
    try {
      existing =
        toDir === dest?.path()
          ? dest.entries()
          : (
              await (destSide === "local" ? localOps : remoteOps(sftpId)).list(
                toDir,
              )
            ).entries;
    } catch {
      existing = [];
    }
    const clash = names.filter((n) => existing.some((e) => e.name === n));
    if (clash.length) {
      const ok = await ask({
        title:
          clash.length === 1
            ? tr("Replace {name}?", { name: clash[0] })
            : tr("Replace {n} items?", { n: clash.length }),
        description: tr(
          "Already in {path}. Files are overwritten; folders are merged, and files in them with the same name are overwritten.",
          { path: toDir },
        ),
        detail: clash.length > 1 ? clash.join("\n") : undefined,
        confirm: tr("Replace"),
        danger: true,
      });
      if (ok === null) return;
    }
    const upload = from === "local";
    try {
      const end = await startTransfer({
        tabId: tab.id,
        sftpId,
        direction: upload ? "upload" : "download",
        localDir: upload ? dir : toDir,
        remoteDir: upload ? toDir : dir,
        names,
      });
      if (end.state === "failed")
        toast.error(upload ? tr("Upload failed") : tr("Download failed"), {
          description: end.error && trError(end.error),
        });
      // The folder that was copied into, and any partial result.
      void pane(destSide)?.refresh();
    } catch (e) {
      if (isLost(e)) onLost();
      toast.error(tr("Could not start the transfer"), {
        description: trError(e),
      });
    }
  };

  const edit = async (side: Side, path: string, name: string) => {
    const remoteSide = side === "remote";
    const [file] = await Promise.all([
      readText(side, remoteSide ? sftpId : null, path),
      loadEditor(),
    ]);
    useTabs.getState().openEditor({
      side,
      hostId: remoteSide ? tab.hostId : null,
      sftpId: remoteSide ? sftpId : null,
      title: remoteSide ? tab.title : tr("This computer"),
      name,
      path: file.path,
      file,
    });
  };

  const editHost = () => {
    const host = useHosts.getState().hosts.find((h) => h.id === tab.hostId);
    if (host) useHosts.getState().openEditor(host);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        <FilePane
          ref={localPane}
          tabId={tab.id}
          side="local"
          title={tr("This computer")}
          ops={localOps}
          onTransfer={(...a) => void transfer(...a)}
          onEdit={(path, name) => edit("local", path, name)}
        />
        <div className="w-px shrink-0 bg-border" />
        <div className="relative flex min-h-0 min-w-0 flex-1">
          {remote ? (
            <FilePane
              ref={remotePane}
              tabId={tab.id}
              side="remote"
              title={tab.title}
              ops={remote}
              startPath={lastRemote}
              onTransfer={(...a) => void transfer(...a)}
              onEdit={(path, name) => edit("remote", path, name)}
              onLost={onLost}
            />
          ) : (
            <div className="flex-1 bg-sidebar/30" />
          )}

          {phase.state === "connecting" && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="flex items-center gap-2 rounded-md border bg-popover px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
                <Loader2 className="size-3.5 animate-spin" />{" "}
                {tr("Connecting to {name}…", { name: tab.title })}
              </span>
            </div>
          )}

          {phase.state === "failed" && (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="w-full max-w-md space-y-3 rounded-xl border bg-popover p-4 shadow-xl">
                <p className="text-sm font-semibold">
                  {tr("Could not open files on {name}", { name: tab.title })}
                </p>
                <TestResult
                  test={{ state: "done", outcome: phase.failure }}
                  onTrust={(fp, replace) => reconnect(fp, replace)}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={editHost}>
                    <Pencil /> {tr("Edit host")}
                  </Button>
                  {phase.failure.status !== "unknown-host-key" &&
                    phase.failure.status !== "host-key-changed" && (
                      <Button size="sm" onClick={() => reconnect()}>
                        <RotateCw /> {tr("Retry")}
                      </Button>
                    )}
                </div>
              </div>
            </div>
          )}

          {phase.state === "lost" && (
            <div className="absolute inset-x-0 top-0 flex items-center gap-3 border-b bg-popover/95 px-4 py-2 text-[13px]">
              <WifiOff className="size-4 shrink-0 text-warning" />
              <span className="min-w-0 truncate">
                {tr("Connection to {name} lost", { name: tab.title })}
              </span>
              <Button size="sm" className="ml-auto" onClick={() => reconnect()}>
                <RotateCw /> {tr("Reconnect")}
              </Button>
            </div>
          )}
        </div>
      </div>
      <Transfers tabId={tab.id} />
    </div>
  );
}
