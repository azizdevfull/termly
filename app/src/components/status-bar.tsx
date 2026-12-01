import { Tooltip } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

export function StatusBar({
  version,
  backendOnline,
}: {
  version: string | null;
  backendOnline: boolean;
}) {
  return (
    <div className="flex h-6 shrink-0 items-center gap-3 border-t bg-rail px-3 text-[11.5px] text-muted-foreground">
      <span>No host selected</span>
      <span className="ml-auto" />
      <Tooltip content="MCP gateway arrives in Phase 1" side="top">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-muted-foreground/50" />
          MCP off
        </span>
      </Tooltip>
      {!backendOnline && (
        <span className="rounded bg-destructive/15 px-1 font-medium text-destructive">
          backend offline
        </span>
      )}
      <span className={cn(!version && "opacity-50")}>
        {version ? `v${version}` : "dev"}
      </span>
    </div>
  );
}
