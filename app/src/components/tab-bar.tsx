import {
  Columns2,
  FileText,
  FolderOpen,
  HeartPulse,
  Home,
  Radio,
  Sparkles,
  SquareTerminal,
  X,
} from "lucide-react";
import { useDirty } from "@/lib/editor";
import { tabTitle, useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { tr } from "@/lib/i18n";

export function TabBar() {
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
  const dirty = useDirty((s) => s.ids);
  const { setActive, close } = useTabs.getState();

  return (
    <div className="flex h-10 shrink-0 items-end gap-0.5 border-b bg-sidebar px-1.5">
      <div className="flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((t) => {
          const split = t.kind === "terminal" && t.panes.length > 1;
          const Icon =
            t.kind === "welcome"
              ? Home
              : t.kind === "whats-new"
                ? Sparkles
                : t.kind === "health"
                  ? HeartPulse
                  : t.kind === "files"
                    ? FolderOpen
                    : t.kind === "editor"
                      ? FileText
                      : split
                        ? Columns2
                        : SquareTerminal;
          const unsaved = dirty.has(t.id);
          const isActive = t.id === active;
          const title = tabTitle(t);
          return (
            <div
              key={t.id}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  close(t.id);
                } else setActive(t.id);
              }}
              className={cn(
                "group relative flex h-8 max-w-56 shrink-0 cursor-pointer items-center gap-2 rounded-t-lg border border-b-0 border-transparent pr-1.5 pl-3 text-[13px] select-none",
                isActive
                  ? "border-border bg-background text-foreground"
                  : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
              )}
            >
              {isActive && (
                <span className="absolute inset-x-3 top-0 h-0.5 rounded-b bg-primary" />
              )}
              <Icon
                className={cn(
                  "size-3.5 shrink-0",
                  t.kind === "terminal" && "text-success",
                  (t.kind === "whats-new" || t.kind === "health") &&
                    "text-primary",
                  t.kind === "files" && "text-warning",
                )}
              />
              <span
                className="truncate"
                title={
                  t.kind === "editor"
                    ? `${t.side === "local" ? tr("This computer") : t.title}: ${t.path}`
                    : undefined
                }
              >
                {title}
              </span>
              {unsaved && (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-warning"
                  role="img"
                  aria-label={tr("Not saved")}
                />
              )}
              {t.kind === "terminal" && t.broadcast && (
                <Radio
                  className="size-3.5 shrink-0 text-warning"
                  aria-label={tr("Broadcast on")}
                />
              )}
              {t.kind !== "welcome" ? (
                <button
                  type="button"
                  aria-label={tr("Close {name}", { name: title })}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => close(t.id)}
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground",
                    isActive ? "visible" : "invisible group-hover:visible",
                  )}
                >
                  <X className="size-3.5" />
                </button>
              ) : (
                <span className="w-1" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
