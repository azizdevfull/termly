import { Plus, Search, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/misc";

export function HostsPanel() {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Hosts
        </span>
        <Tooltip content="Adding hosts arrives in Phase 1">
          <span>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled
              aria-label="Add host"
            >
              <Plus />
            </Button>
          </span>
        </Tooltip>
      </div>
      <div className="p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Filter hosts" className="h-7 pl-7" disabled />
        </div>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-10 text-center">
        <span className="flex size-9 items-center justify-center rounded-lg bg-muted">
          <Server className="size-4 text-muted-foreground" />
        </span>
        <p className="font-medium">No hosts yet</p>
        <p className="text-xs text-muted-foreground">
          Add a server or import your{" "}
          <span className="font-mono">~/.ssh/config</span>.
        </p>
      </div>
    </div>
  );
}
