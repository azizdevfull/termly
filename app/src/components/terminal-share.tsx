import { useEffect, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import { Bot, Eye, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/misc";
import type { Suggestion } from "@/lib/shared-terminals";
import { useKeys } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { tr, trError } from "@/lib/i18n";

/** Newest lines handed over for a read; the gateway cuts them further. */
const READ_LINES = 2000;

/** The text of a terminal, with wrapped lines joined again. */
export function terminalText(term: Terminal): string {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  let start = Math.max(0, buffer.length - READ_LINES);
  // Not from the middle of a long line, which could hide what a secret is.
  while (start > 0 && buffer.getLine(start)?.isWrapped) start--;
  for (let i = start; i < buffer.length; i++) {
    const line = buffer.getLine(i);
    if (!line) continue;
    const wraps = buffer.getLine(i + 1)?.isWrapped ?? false;
    const text = line.translateToString(!wraps);
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  return lines.join("\n").trimEnd();
}

/** Always shown while shared, so nobody forgets that agents are watching. */
export function ShareButton({
  shared,
  onChange,
}: {
  shared: boolean;
  onChange: (shared: boolean) => void;
}) {
  const keys = useKeys("share");
  const label = shared
    ? tr("Stop sharing with AI agents")
    : tr("Share with AI: agents can read this terminal and suggest commands");
  return (
    <button
      type="button"
      title={keys ? `${label} (${keys})` : label}
      aria-label={label}
      aria-pressed={shared}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onChange(!shared)}
      className={cn(
        "absolute right-4 bottom-2 z-10 flex h-6 items-center gap-1.5 rounded-md border bg-popover px-2 text-[11.5px] shadow-sm transition-opacity",
        shared
          ? "border-primary/50 text-primary"
          : "text-muted-foreground opacity-0 group-hover/term:opacity-80 hover:!opacity-100 focus-visible:opacity-100",
      )}
    >
      {shared ? <Eye className="size-3.5" /> : <Bot className="size-3.5" />}
      {shared ? tr("Visible to AI") : tr("Share with AI")}
      {shared && <X className="size-3" />}
    </button>
  );
}

/** Where the cursor is, in pixels inside the terminal's box. */
function cursorAt(term: Terminal, box: HTMLElement) {
  const screen = term.element?.querySelector(".xterm-screen");
  if (!screen) return null;
  const { cursorX, cursorY, baseY, viewportY } = term.buffer.active;
  const row = baseY + cursorY - viewportY;
  if (row < 0 || row >= term.rows) return null;
  const s = screen.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const width = s.width / term.cols;
  const height = s.height / term.rows;
  return {
    left: s.left - b.left + cursorX * width,
    top: s.top - b.top + row * height,
    maxWidth: s.width - cursorX * width,
    height,
  };
}

/** The suggested command in grey after the prompt, and why it is there. */
export function SuggestionBar({
  term,
  box,
  suggestion,
  keysActive,
  canInsert,
  color,
  below,
  onInsert,
  onDismiss,
}: {
  term: Terminal;
  box: HTMLElement;
  suggestion: Suggestion;
  /** Tab and Esc answer it; off once the user typed something else. */
  keysActive: boolean;
  /** Off while a full-screen program such as vim would get the text. */
  canInsert: boolean;
  color: string;
  /** Leaves room for the search bar. */
  below: boolean;
  onInsert: () => void;
  onDismiss: () => void;
}) {
  const [at, setAt] = useState(() => cursorAt(term, box));
  useEffect(() => {
    const move = () => setAt(cursorAt(term, box));
    const subs = [term.onRender(move), term.onScroll(move)];
    return () => subs.forEach((s) => s.dispose());
  }, [term, box]);

  return (
    <>
      {at && keysActive && canInsert && (
        <span
          aria-hidden
          className="pointer-events-none absolute z-[5] truncate font-mono whitespace-pre opacity-50"
          style={{
            left: at.left,
            top: at.top,
            maxWidth: at.maxWidth,
            lineHeight: `${at.height}px`,
            fontSize: term.options.fontSize,
            color,
          }}
        >
          {suggestion.command}
        </span>
      )}
      <div
        role="status"
        className={cn(
          "absolute inset-x-3 z-10 space-y-1.5 rounded-lg border bg-popover px-3 py-2 text-[13px] shadow-lg",
          // Never over the prompt.
          at && at.top < box.clientHeight / 2
            ? "bottom-10"
            : below
              ? "top-12"
              : "top-2",
          suggestion.risk && "border-warning/50",
        )}
      >
        <div className="flex items-start gap-2">
          <Bot className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="min-w-0 flex-1 text-muted-foreground">
            <span className="font-medium text-foreground">
              {suggestion.agent}
            </span>
            : {suggestion.reason}
          </p>
          <span className="flex shrink-0 gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onDismiss}
            >
              {tr("Dismiss")} {keysActive && canInsert && <Kbd>Esc</Kbd>}
            </Button>
            <Button
              size="sm"
              disabled={!canInsert}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onInsert}
            >
              {tr("Insert")} {keysActive && canInsert && <Kbd>Tab</Kbd>}
            </Button>
          </span>
        </div>
        <pre className="max-h-24 overflow-auto rounded-md bg-muted/60 px-2 py-1 font-mono text-[12px] break-all whitespace-pre-wrap">
          {suggestion.command}
        </pre>
        {suggestion.risk && (
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <TriangleAlert className="size-3.5 shrink-0" />
            {tr("Flagged as risky: {risk}", { risk: trError(suggestion.risk) })}
          </p>
        )}
        <p className="text-[11.5px] text-muted-foreground">
          {canInsert
            ? tr("Insert only types it. It runs when you press Enter.")
            : tr("Close the full-screen program first, then insert it.")}
        </p>
      </div>
    </>
  );
}
