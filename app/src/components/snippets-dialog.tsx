import { useState } from "react";
import {
  Layers,
  Pencil,
  Play,
  Plus,
  Radio,
  SquareChevronRight,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/misc";
import {
  runSnippet,
  useSnippets,
  type Snippet,
  type SnippetTarget,
} from "@/lib/snippets";
import { cn } from "@/lib/utils";
import { useKeys } from "@/lib/shortcuts";
import { tr, trRich } from "@/lib/i18n";

interface Draft {
  id?: string;
  name: string;
  command: string;
  run: boolean;
}

const EMPTY: Draft = { name: "", command: "", run: true };

export function SnippetsDialog() {
  const open = useSnippets((s) => s.dialogOpen);
  const keys = useKeys("snippets");
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => useSnippets.getState().openDialog(o)}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{tr("Snippets")}</DialogTitle>
          <DialogDescription>
            {keys
              ? trRich(
                  "Commands you run often. Send one to the focused terminal with {keys}, or to every pane or every open terminal at once.",
                  { keys: <span className="font-mono">{keys}</span> },
                )
              : tr(
                  "Commands you run often. Send one to the focused terminal, or to every pane or every open terminal at once.",
                )}
          </DialogDescription>
        </DialogHeader>
        {open && <SnippetsBody />}
      </DialogContent>
    </Dialog>
  );
}

function SnippetsBody() {
  const snippets = useSnippets((s) => s.snippets);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const editing = draft.id !== undefined;
  const valid = draft.name.trim() && draft.command.trim();

  const send = (s: Snippet, target: SnippetTarget) => {
    useSnippets.getState().openDialog(false);
    runSnippet(s, target);
  };

  return (
    <div className="space-y-4 overflow-y-auto px-5 pb-5">
      {snippets.length > 0 ? (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
          {snippets.map((s) => (
            <li key={s.id} className="flex items-center gap-2 px-3 py-2">
              <SquareChevronRight className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{s.name}</p>
                <p className="truncate font-mono text-[11.5px] text-muted-foreground">
                  {s.command.split("\n")[0]}
                  {s.command.includes("\n") && " …"}
                  {!s.run && ` ${tr("(no Enter)")}`}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-[11.5px]"
                title={tr("Run in the focused terminal")}
                onClick={() => send(s, "pane")}
              >
                <Play className="size-3.5" /> {tr("Run")}
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                title={tr("Run in every pane of this tab")}
                aria-label={tr("Run {name} in every pane", { name: s.name })}
                onClick={() => send(s, "tab")}
              >
                <Layers />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                title={tr("Run in every open terminal")}
                aria-label={tr("Run {name} in every open terminal", {
                  name: s.name,
                })}
                onClick={() => send(s, "all")}
              >
                <Radio />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={tr("Edit {name}", { name: s.name })}
                onClick={() => setDraft({ ...s })}
              >
                <Pencil />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={tr("Delete {name}", { name: s.name })}
                onClick={() => {
                  useSnippets.getState().remove(s.id);
                  if (draft.id === s.id) setDraft(EMPTY);
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          {trRich("No snippets yet. Add one below, e.g. {example}.", {
            example: (
              <span className="font-mono">
                docker compose logs -f --tail 100
              </span>
            ),
          })}
        </p>
      )}

      <form
        className="space-y-2 rounded-lg border bg-muted/30 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          useSnippets.getState().save(draft);
          setDraft(EMPTY);
        }}
      >
        <Label>{editing ? tr("Edit snippet") : tr("New snippet")}</Label>
        <Input
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder={tr("Name, e.g. Tail nginx errors")}
          maxLength={60}
        />
        <Textarea
          value={draft.command}
          onChange={(e) => setDraft({ ...draft, command: e.target.value })}
          placeholder="tail -f /var/log/nginx/error.log"
          spellCheck={false}
          rows={Math.min(8, Math.max(2, draft.command.split("\n").length))}
          className="font-mono text-[12.5px]"
        />
        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={draft.run}
              onChange={(e) => setDraft({ ...draft, run: e.target.checked })}
              className={cn("size-3.5 accent-primary")}
            />
            {tr("Press Enter after typing it")}
          </label>
          <span className="ml-auto flex gap-2">
            {editing && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setDraft(EMPTY)}
              >
                {tr("Cancel")}
              </Button>
            )}
            <Button type="submit" size="sm" disabled={!valid}>
              {editing ? (
                tr("Save")
              ) : (
                <>
                  <Plus /> {tr("Add snippet")}
                </>
              )}
            </Button>
          </span>
        </div>
      </form>
    </div>
  );
}
