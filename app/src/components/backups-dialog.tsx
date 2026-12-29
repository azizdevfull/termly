import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Loader2, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { create } from "zustand";
import { formatBytes } from "@/components/approval-dialog";
import { confirmDestructive } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/misc";
import type { Host } from "@/lib/hosts";
import { dateLocale, tr, trError } from "@/lib/i18n";

interface Backups {
  files: { path: string; bytes: number }[];
  asRoot: boolean;
  partial: boolean;
}

const useDialog = create<{ host: Host | null }>(() => ({ host: null }));

export const openBackups = (host: Host) => useDialog.setState({ host });

export function BackupsDialog() {
  const host = useDialog((s) => s.host);
  return (
    <Dialog
      open={!!host}
      onOpenChange={(o) => !o && useDialog.setState({ host: null })}
    >
      <DialogContent className="max-w-2xl">
        {host && <Body key={host.id} host={host} />}
      </DialogContent>
    </Dialog>
  );
}

const DAY = 24 * 60 * 60 * 1000;

/** The original path and when the copy was made, by the server's clock. */
function parse(path: string): { file: string; made: Date } {
  const m =
    /^([\s\S]*)\.termly-bak-(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:-\d+)?$/.exec(
      path,
    );
  if (!m) return { file: path, made: new Date(0) };
  const [y, mo, d, h, mi, s] = m.slice(2).map(Number);
  return { file: m[1], made: new Date(y, mo - 1, d, h, mi, s) };
}

function Body({ host }: { host: Host }) {
  const [found, setFound] = useState<Backups | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const search = useCallback(
    () =>
      invoke<Backups>("backups_list", { hostId: host.id }).then(
        (b) => {
          setFound(b);
          setPicked(new Set());
        },
        (e: unknown) => setError(trError(e)),
      ),
    [host.id],
  );
  useEffect(() => void search(), [search]);

  const files = useMemo(
    () => (found?.files ?? []).map((f) => ({ ...f, ...parse(f.path) })),
    [found],
  );
  const chosen = files.filter((f) => picked.has(f.path));
  const size = chosen.reduce((sum, f) => sum + f.bytes, 0);

  const pickOlder = (days: number) => {
    const before = Date.now() - days * DAY;
    setPicked(
      new Set(
        files.filter((f) => f.made.getTime() <= before).map((f) => f.path),
      ),
    );
  };

  const remove = async () => {
    const ok = await confirmDestructive({
      title: tr("Delete {n} copies on {host}?", {
        n: chosen.length,
        host: host.alias,
      }),
      description: tr(
        "This cannot be undone, and the file changes they belong to can no longer be undone either.",
      ),
      confirm: tr("Delete"),
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await invoke("backups_delete", {
        hostId: host.id,
        paths: chosen.map((f) => f.path),
        asRoot: found?.asRoot ?? false,
      });
      toast.success(tr("{n} copies deleted", { n: chosen.length }));
    } catch (e) {
      setError(trError(e));
    }
    // Shows what is really left, also after a failure.
    await search();
    setBusy(false);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          {tr("Old file copies")}
          <Badge variant="outline" className="font-mono">
            {host.alias}
          </Badge>
        </DialogTitle>
        <DialogDescription>
          {tr(
            "Termly keeps a .termly-bak copy each time an agent changes a file or you undo a change. Copies stay on the server until you delete them and may hold old passwords.",
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-24 space-y-3 overflow-y-auto px-5 text-[13px]">
        {error && <p className="text-destructive">{error}</p>}
        {!found && !error && (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {tr("Searching the server. This can take a minute…")}
          </p>
        )}
        {found && (found.partial || !found.asRoot) && (
          <p className="flex items-start gap-2 text-xs text-warning">
            <TriangleAlert className="mt-px size-3.5 shrink-0" />
            {found.partial
              ? tr("The search was cut short; there may be more copies.")
              : tr(
                  "Searched without root: copies in folders your login cannot open are missing.",
                )}
          </p>
        )}
        {found && files.length === 0 && (
          <p className="text-muted-foreground">{tr("No copies found.")}</p>
        )}
        {files.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-muted-foreground">
                {tr("Select:")}
              </span>
              <Button size="sm" variant="outline" onClick={() => pickOlder(30)}>
                {tr("Older than {n} days", { n: 30 })}
              </Button>
              <Button size="sm" variant="outline" onClick={() => pickOlder(7)}>
                {tr("Older than {n} days", { n: 7 })}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPicked(new Set(files.map((f) => f.path)))}
              >
                {tr("All")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={picked.size === 0}
                onClick={() => setPicked(new Set())}
              >
                {tr("None")}
              </Button>
            </div>
            <ul className="divide-y rounded-lg border">
              {files.map((f) => (
                <li key={f.path}>
                  <label className="flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent/50">
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={picked.has(f.path)}
                      disabled={busy}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(f.path);
                        else next.delete(f.path);
                        setPicked(next);
                      }}
                    />
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[12px]"
                      title={f.path}
                    >
                      {f.file}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formatBytes(f.bytes)}
                    </span>
                    <span className="w-32 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                      {f.made.toLocaleString(dateLocale(), {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <DialogFooter>
        <span className="mr-auto text-xs text-muted-foreground">
          {chosen.length > 0 &&
            tr("{n} selected, {size}", {
              n: chosen.length,
              size: formatBytes(size),
            })}
        </span>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || chosen.length === 0}
          onClick={() => void remove()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
          {tr("Delete…")}
        </Button>
      </DialogFooter>
    </>
  );
}
