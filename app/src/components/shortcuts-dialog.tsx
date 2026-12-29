import { useEffect, useState } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, Label } from "@/components/ui/misc";
import {
  ACTION_IDS,
  ACTIONS,
  actionFor,
  addKey,
  comboOf,
  keysOf,
  removeKey,
  resetAllKeys,
  resetKeys,
  showCombo,
  TERMINAL_ACTIONS,
  usable,
  useShortcuts,
  type ActionId,
  type Combo,
} from "@/lib/shortcuts";
import { tr } from "@/lib/i18n";

const useDialog = create<{ open: boolean }>(() => ({ open: false }));

export const openShortcuts = () => useDialog.setState({ open: true });

export function ShortcutsDialog() {
  const open = useDialog((s) => s.open);
  return (
    <Dialog open={open} onOpenChange={(o) => useDialog.setState({ open: o })}>
      <DialogContent className="max-w-xl">{open && <Body />}</DialogContent>
    </Dialog>
  );
}

function Body() {
  const custom = useShortcuts((s) => s.custom);
  const [recording, setRecording] = useState<ActionId | null>(null);
  /** Pressed keys that another action already has. */
  const [taken, setTaken] = useState<{ combo: Combo; by: ActionId } | null>(
    null,
  );
  const [hint, setHint] = useState(false);

  const appActions = ACTION_IDS.filter((id) => !TERMINAL_ACTIONS.includes(id));

  const stop = () => {
    setRecording(null);
    setTaken(null);
    setHint(false);
  };

  useEffect(() => {
    if (!recording) return;
    // On the window in the capture phase: before the dialog sees Esc or Tab.
    const onKey = (e: KeyboardEvent) => {
      // While asking about taken keys, Tab and Enter work the buttons.
      if (taken && e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return stop();
      const combo = comboOf(e);
      if (!combo) return;
      if (!usable(combo)) return setHint(true);
      const by = actionFor(combo);
      if (by && by !== recording) return setTaken({ combo, by });
      addKey(recording, combo);
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, taken]);

  const row = (id: ActionId) => (
    <li key={id} className="px-3 py-1.5 text-[13px]">
      <div className="flex min-h-7 items-center gap-2">
        <span className="min-w-0 flex-1">{tr(ACTIONS[id].label)}</span>
        {recording === id && !taken ? (
          <span className="text-xs text-primary">
            {hint
              ? tr("Add Ctrl or Alt, or use F1–F12. Esc cancels.")
              : tr("Press the new keys… Esc cancels.")}
          </span>
        ) : (
          <span className="flex flex-wrap justify-end gap-1">
            {keysOf(id, custom).map((combo) => (
              <Kbd key={combo} className="gap-1 pr-0.5">
                {showCombo(combo)}
                <button
                  type="button"
                  className="rounded-sm p-0.5 hover:bg-accent hover:text-foreground"
                  aria-label={tr("Remove {keys}", { keys: showCombo(combo) })}
                  onClick={() => removeKey(id, combo)}
                >
                  <X className="size-3" />
                </button>
              </Kbd>
            ))}
            {keysOf(id, custom).length === 0 && (
              <span className="text-xs text-muted-foreground">
                {tr("no keys")}
              </span>
            )}
          </span>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={tr("Add keys for {action}", {
            action: tr(ACTIONS[id].label),
          })}
          title={tr("Add keys")}
          onClick={(e) => {
            // Or a pressed Space or Enter would click it again.
            e.currentTarget.blur();
            stop();
            if (recording !== id) setRecording(id);
          }}
        >
          <Plus />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          className={custom[id] ? undefined : "invisible"}
          aria-label={tr("Default keys for {action}", {
            action: tr(ACTIONS[id].label),
          })}
          title={tr("Back to default")}
          onClick={() => resetKeys(id)}
        >
          <RotateCcw />
        </Button>
      </div>
      {recording === id && taken && (
        <div className="mt-1 mb-1 flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs">
          <span className="flex-1">
            {tr("{keys} is used for “{action}”.", {
              keys: showCombo(taken.combo),
              action: tr(ACTIONS[taken.by].label),
            })}
          </span>
          <Button size="sm" variant="ghost" onClick={stop}>
            {tr("Cancel")}
          </Button>
          <Button
            size="sm"
            autoFocus
            onClick={() => {
              addKey(id, taken.combo);
              stop();
            }}
          >
            {tr("Use it here")}
          </Button>
        </div>
      )}
    </li>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{tr("Shortcuts")}</DialogTitle>
        <DialogDescription>
          {tr(
            "Click + and press the keys you want. An action can have several. Changes apply right away.",
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 overflow-y-auto px-5 pb-1">
        <section className="space-y-1.5">
          <Label>{tr("Terminal")}</Label>
          <ul className="divide-y rounded-lg border">
            {TERMINAL_ACTIONS.map(row)}
          </ul>
          <p className="text-[11.5px] text-muted-foreground">
            {tr(
              "Ctrl C copies only while text is selected; otherwise it stops the running program, as always. Keys you use here no longer reach the server: with Ctrl V for paste, for example, vim does not see it.",
            )}
          </p>
        </section>
        <section className="space-y-1.5">
          <Label>{tr("App")}</Label>
          <ul className="divide-y rounded-lg border">{appActions.map(row)}</ul>
          <p className="text-[11.5px] text-muted-foreground">
            {tr("Ctrl 1…9 goes to a tab, unless you use those keys here.")}
          </p>
        </section>
      </div>
      <DialogFooter>
        <Button
          size="sm"
          variant="ghost"
          disabled={Object.keys(custom).length === 0}
          onClick={() => {
            stop();
            resetAllKeys();
          }}
        >
          <RotateCcw /> {tr("Reset all")}
        </Button>
      </DialogFooter>
    </>
  );
}
