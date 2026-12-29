import { useEffect, useRef, useState } from "react";
import type { SearchAddon } from "@xterm/addon-search";
import { CaseSensitive, ChevronDown, ChevronUp, Regex, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NO_AUTOCORRECT } from "@/components/ui/input";
import { isAction } from "@/lib/shortcuts";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { tr } from "@/lib/i18n";

/** Matches are counted and marked up to this many. */
export const SEARCH_LIMIT = 1000;

const COLORS = {
  dark: {
    matchBackground: "#7a6a1e",
    matchOverviewRuler: "#c9a500",
    activeMatchBackground: "#c2571a",
    activeMatchColorOverviewRuler: "#ff8c3b",
  },
  light: {
    matchBackground: "#ffe58a",
    matchOverviewRuler: "#d9a800",
    activeMatchBackground: "#ffb27a",
    activeMatchColorOverviewRuler: "#e0621b",
  },
};

function validRegex(text: string): boolean {
  try {
    new RegExp(text);
    return true;
  } catch {
    return false;
  }
}

/** Search bar over a terminal. */
export function TerminalSearch({
  addon,
  initial,
  onQuery,
  onClose,
}: {
  addon: SearchAddon;
  /** Text to start with. */
  initial: string;
  onQuery: (query: string) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const colors = COLORS[useTheme((s) => s.theme)];
  const [query, setQuery] = useState(initial);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [found, setFound] = useState({ index: -1, count: 0 });
  const bad = regex && !validRegex(query);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  useEffect(() => {
    const sub = addon.onDidChangeResults((r) =>
      setFound({ index: r.resultIndex, count: r.resultCount }),
    );
    return () => {
      sub.dispose();
      addon.clearDecorations();
    };
  }, [addon]);

  const find = (back: boolean) => {
    if (!query || bad) return;
    const options = { caseSensitive, regex, decorations: colors };
    if (back) addon.findPrevious(query, options);
    else addon.findNext(query, options);
  };

  // Typing searches at once, starting from the newest output.
  useEffect(() => {
    if (!query || bad) {
      addon.clearDecorations();
      return;
    }
    addon.findPrevious(query, {
      caseSensitive,
      regex,
      decorations: colors,
      incremental: true,
    });
  }, [addon, query, caseSensitive, regex, bad, colors]);

  const status = !query
    ? ""
    : bad
      ? tr("Bad pattern")
      : found.count === 0
        ? tr("No matches")
        : found.index < 0
          ? `${found.count}${found.count >= SEARCH_LIMIT ? "+" : ""}`
          : `${found.index + 1} / ${found.count}${found.count >= SEARCH_LIMIT ? "+" : ""}`;

  return (
    <div
      role="search"
      className="absolute top-2 right-4 z-10 flex items-center gap-0.5 rounded-lg border bg-popover py-1 pr-1 pl-2.5 shadow-lg"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        } else if (e.key === "Enter" && e.target === input.current) {
          e.preventDefault();
          // Like most terminals: Enter goes up, to older output.
          find(!e.shiftKey);
        } else if (isAction(e.nativeEvent, "find")) {
          // Or the web view opens its own search.
          e.preventDefault();
          input.current?.select();
        }
      }}
    >
      <input
        ref={input}
        {...NO_AUTOCORRECT}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          onQuery(e.target.value);
        }}
        placeholder={tr("Find in terminal")}
        aria-label={tr("Find in terminal")}
        className="h-6 w-44 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
      />
      <span
        role="status"
        className={cn(
          "min-w-16 px-1 text-right text-[11.5px] text-muted-foreground tabular-nums",
          query && (bad || found.count === 0) && "text-destructive",
        )}
      >
        {status}
      </span>
      <Button
        size="icon-xs"
        variant={caseSensitive ? "secondary" : "ghost"}
        aria-pressed={caseSensitive}
        title={tr("Match case")}
        aria-label={tr("Match case")}
        onClick={() => setCaseSensitive((v) => !v)}
      >
        <CaseSensitive />
      </Button>
      <Button
        size="icon-xs"
        variant={regex ? "secondary" : "ghost"}
        aria-pressed={regex}
        title={tr("Regular expression")}
        aria-label={tr("Regular expression")}
        onClick={() => setRegex((v) => !v)}
      >
        <Regex />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        title={tr("Older match (Enter)")}
        aria-label={tr("Older match (Enter)")}
        onClick={() => find(true)}
      >
        <ChevronUp />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        title={tr("Newer match (Shift Enter)")}
        aria-label={tr("Newer match (Shift Enter)")}
        onClick={() => find(false)}
      >
        <ChevronDown />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        title={tr("Close")}
        aria-label={tr("Close")}
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}
