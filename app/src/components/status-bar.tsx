import { Tooltip } from "@/components/ui/misc";
import { checkForUpdates } from "@/lib/updater";

export function StatusBar({ version }: { version: string | null }) {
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
      {version ? (
        <Tooltip content="Check for updates" side="top">
          <button
            type="button"
            onClick={() => void checkForUpdates(true)}
            className="rounded px-1 hover:bg-accent hover:text-foreground"
          >
            v{version}
          </button>
        </Tooltip>
      ) : (
        <span className="opacity-50">dev</span>
      )}
    </div>
  );
}
