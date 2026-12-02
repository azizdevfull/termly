import { useMemo, useState } from "react";
import {
  FileDown,
  Pencil,
  Plug,
  Plus,
  Search,
  Server,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { confirmDestructive } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/misc";
import { authLabel, useHosts, type Host } from "@/lib/hosts";
import { importSshConfig } from "@/lib/import";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";

const PERMISSION_DOT: Record<Host["permission"], string> = {
  "read-only": "bg-success",
  ask: "bg-warning",
  auto: "bg-destructive",
};

async function deleteHost(host: Host) {
  const ok = await confirmDestructive({
    title: `Delete ${host.alias}?`,
    description:
      "The host and its saved password or passphrase are removed from this computer. The server itself is not touched.",
    confirm: "Delete",
  });
  if (!ok) return;
  try {
    await useHosts.getState().remove(host.id);
    toast.success(`Deleted ${host.alias}`);
  } catch (e) {
    toast.error("Could not delete host", { description: String(e) });
  }
}

function HostRow({ host }: { host: Host }) {
  const { openEditor } = useHosts.getState();
  return (
    <div
      onDoubleClick={() => useTabs.getState().openTerminal(host)}
      className="group flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-accent/60"
    >
      <span className="relative flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
        <Server className="size-3.5 text-muted-foreground" />
        <Tooltip content={`Agent access: ${host.permission}`} side="right">
          <span
            className={cn(
              "absolute -right-0.5 -bottom-0.5 size-2 rounded-full border-2 border-sidebar",
              PERMISSION_DOT[host.permission],
            )}
          />
        </Tooltip>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{host.alias}</span>
        <span className="block truncate font-mono text-[11px] text-muted-foreground">
          {host.user}@{host.address}
          {host.port !== 22 && `:${host.port}`} · {authLabel(host.auth)}
        </span>
      </span>
      <span className="hidden items-center group-hover:flex">
        <Tooltip content="Open terminal">
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => useTabs.getState().openTerminal(host)}
            aria-label={`Open terminal on ${host.alias}`}
          >
            <SquareTerminal />
          </Button>
        </Tooltip>
        <Tooltip content="Test connection">
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => openEditor(host, true)}
            aria-label={`Test ${host.alias}`}
          >
            <Plug />
          </Button>
        </Tooltip>
        <Tooltip content="Edit">
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => openEditor(host)}
            aria-label={`Edit ${host.alias}`}
          >
            <Pencil />
          </Button>
        </Tooltip>
        <Tooltip content="Delete">
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={() => void deleteHost(host)}
            aria-label={`Delete ${host.alias}`}
            className="hover:text-destructive"
          >
            <Trash2 />
          </Button>
        </Tooltip>
      </span>
    </div>
  );
}

export function HostsPanel() {
  const hosts = useHosts((s) => s.hosts);
  const { openEditor } = useHosts.getState();
  const [filter, setFilter] = useState("");

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return hosts;
    return hosts.filter((h) =>
      [h.alias, h.address, h.user, ...h.tags].some((v) =>
        v.toLowerCase().includes(q),
      ),
    );
  }, [hosts, filter]);

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Hosts {hosts.length > 0 && `· ${hosts.length}`}
        </span>
        <span className="flex items-center">
          <Tooltip content="Import ~/.ssh/config">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => void importSshConfig()}
              aria-label="Import SSH config"
            >
              <FileDown />
            </Button>
          </Tooltip>
          <Tooltip content="New host">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => openEditor(null)}
              aria-label="New host"
            >
              <Plus />
            </Button>
          </Tooltip>
        </span>
      </div>

      {hosts.length > 0 && (
        <div className="p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter hosts"
              className="h-7 pl-7"
            />
          </div>
        </div>
      )}

      {hosts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-10 text-center">
          <span className="flex size-9 items-center justify-center rounded-lg bg-muted">
            <Server className="size-4 text-muted-foreground" />
          </span>
          <p className="font-medium">No hosts yet</p>
          <p className="text-xs text-muted-foreground">
            Add a server or import your{" "}
            <span className="font-mono">~/.ssh/config</span>.
          </p>
          <Button size="sm" className="mt-2" onClick={() => openEditor(null)}>
            <Plus /> New host
          </Button>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {shown.map((h) => (
            <HostRow key={h.id} host={h} />
          ))}
          {shown.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              No hosts match “{filter}”
            </p>
          )}
        </div>
      )}
    </div>
  );
}
