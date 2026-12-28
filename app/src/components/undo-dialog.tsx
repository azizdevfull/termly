import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Loader2, TriangleAlert, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { DiffView, formatBytes } from "@/components/approval-dialog";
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
import type { Activity, FileVersion, UndoPreview } from "@/lib/mcp";
import { tr, trError } from "@/lib/i18n";

const cut = (v: FileVersion | null) =>
  !!v && v.text !== null && new TextEncoder().encode(v.text).length < v.bytes;

/** Compares a file with its version before an agent's change and restores it. */
export function UndoDialog({
  entry,
  onClose,
}: {
  entry: Activity;
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<UndoPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    invoke<UndoPreview>("mcp_undo_preview", { id: entry.id })
      .then((p) => !gone && setPreview(p))
      .catch((e: unknown) => !gone && setError(trError(e)));
    return () => {
      gone = true;
    };
  }, [entry.id]);

  const undo = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await invoke("mcp_undo", {
        id: entry.id,
        expected: preview.current?.sha256 ?? null,
      });
      toast.success(tr("Change undone"), { description: preview.path });
      onClose();
    } catch (e) {
      setError(trError(e));
      setPreview(null);
      setBusy(false);
    }
  };

  const current = preview?.current ?? null;
  const previous = preview?.previous ?? null;
  const same = !!preview && current?.sha256 === previous?.sha256;
  const binary =
    (current && current.text === null) || (previous && previous.text === null);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Undo2 className="size-4.5 text-primary" />
            {tr("Undo this change?")}
            <Badge variant="outline" className="ml-1 font-mono">
              {entry.host}
            </Badge>
          </DialogTitle>
          <DialogDescription className="font-mono break-all">
            {entry.undo?.path}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 py-4 text-[13px]">
          {error && <p className="text-destructive">{error}</p>}
          {!preview && !error && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {tr("Reading both versions…")}
            </p>
          )}
          {same && (
            <p>{tr("The file is already as it was before this change.")}</p>
          )}
          {preview && !same && (
            <>
              {preview.changedSince && (
                <p className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-warning">
                  <TriangleAlert className="size-4 shrink-0" />
                  {tr(
                    "The file changed again after this. Undoing drops those changes too.",
                  )}
                </p>
              )}
              <p className="text-muted-foreground">
                {previous
                  ? tr("This is what undoing changes:")
                  : tr("The file did not exist before. Undoing deletes it.")}
              </p>
              {binary ? (
                <p>
                  {tr("Binary file: {now} now, {before} before.", {
                    now: formatBytes(current?.bytes ?? 0),
                    before: formatBytes(previous?.bytes ?? 0),
                  })}
                </p>
              ) : (
                <DiffView
                  before={current?.text ?? ""}
                  after={previous?.text ?? ""}
                  partial={cut(current) || cut(previous)}
                />
              )}
              <p className="text-[11.5px] text-muted-foreground">
                {tr(
                  "The current version is kept as a .termly-bak copy, so you can undo this too.",
                )}
              </p>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {preview && !same ? tr("Cancel") : tr("Close")}
          </Button>
          {preview && !same && (
            <Button
              size="sm"
              variant={previous ? "default" : "destructive"}
              disabled={busy}
              onClick={() => void undo()}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Undo2 />}
              {previous ? tr("Restore") : tr("Delete the file")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
