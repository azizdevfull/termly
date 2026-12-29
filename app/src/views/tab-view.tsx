import type { CSSProperties } from "react";
import { Radio, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/misc";
import { useKeys } from "@/lib/shortcuts";
import { useTabs, type SplitDir, type TerminalTab } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { TerminalView } from "@/views/terminal";
import { tr, trRich } from "@/lib/i18n";

const AREAS = "abcd";

/**
 * Grid areas for `n` panes. Panes stay in one flat list keyed by id, so
 * adding or closing one never remounts the others (no reconnects).
 */
function grid(n: number, dir: SplitDir): CSSProperties {
  const areas =
    n <= 1
      ? ['"a"']
      : n === 2
        ? dir === "row"
          ? ['"a b"']
          : ['"a"', '"b"']
        : n === 3
          ? dir === "row"
            ? ['"a b"', '"a c"']
            : ['"a a"', '"b c"']
          : ['"a b"', '"c d"'];
  const cols = areas[0].split(" ").length;
  return {
    gridTemplateAreas: areas.join(" "),
    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${areas.length}, minmax(0, 1fr))`,
  };
}

export function TabView({
  tab,
  visible,
}: {
  tab: TerminalTab;
  visible: boolean;
}) {
  const multi = tab.panes.length > 1;
  const broadcastKeys = useKeys("broadcast");
  return (
    <div className="flex h-full flex-col">
      {tab.broadcast && (
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-warning/40 bg-warning/12 px-3 text-xs text-warning">
          <Radio className="size-3.5" />
          {tr("Broadcast on: typing goes to all {n} panes", {
            n: tab.panes.length,
          })}
          <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
            {broadcastKeys &&
              trRich("{keys} to stop", { keys: <Kbd>{broadcastKeys}</Kbd> })}
          </span>
        </div>
      )}
      <div
        className={cn("grid min-h-0 flex-1", multi && "gap-px bg-border")}
        style={grid(tab.panes.length, tab.dir)}
      >
        {tab.panes.map((p, i) => {
          const focused = p.id === tab.focused;
          return (
            <div
              key={p.id}
              style={{ gridArea: AREAS[i] }}
              className="relative flex min-h-0 min-w-0 flex-col"
              onMouseDown={() => useTabs.getState().focusPane(tab.id, p.id)}
            >
              {multi && (
                <div
                  className={cn(
                    "flex h-6 shrink-0 items-center gap-2 bg-sidebar px-2.5 text-[11.5px]",
                    focused ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      focused ? "bg-primary" : "bg-muted-foreground/40",
                    )}
                  />
                  <span className="truncate font-medium">{p.title}</span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    className="ml-auto size-5"
                    aria-label={tr("Close {name} pane", { name: p.title })}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => useTabs.getState().closePane(tab.id, p.id)}
                  >
                    <X />
                  </Button>
                </div>
              )}
              <div
                className={cn(
                  "relative min-h-0 flex-1",
                  multi &&
                    focused &&
                    "after:pointer-events-none after:absolute after:inset-0 after:ring-1 after:ring-primary/50 after:ring-inset",
                )}
              >
                <TerminalView
                  tabId={tab.id}
                  paneId={p.id}
                  hostId={p.hostId}
                  title={p.title}
                  visible={visible}
                  focused={focused}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
