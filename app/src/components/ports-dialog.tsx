import { useState } from "react";
import {
  Bot,
  Cable,
  Copy,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { TestResult } from "@/components/test-result";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge, Label } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHosts, type Forward, type Host } from "@/lib/hosts";
import { tr, trError } from "@/lib/i18n";
import {
  closeTunnel,
  deleteForward,
  localAddress,
  openTunnel,
  saveForward,
  targetAddress,
  useTunnels,
  type Tunnel,
  type TunnelFailure,
} from "@/lib/tunnels";
import { cn } from "@/lib/utils";

interface Draft {
  /** Set while editing a saved forward. */
  id?: string;
  hostId: string;
  name: string;
  kind: "service" | "socks";
  localPort: string;
  host: string;
  port: string;
}

const emptyDraft = (hostId: string): Draft => ({
  hostId,
  name: "",
  kind: "service",
  localPort: "",
  host: "127.0.0.1",
  port: "",
});

/** A port number, or null when it is not one. */
function parsePort(text: string): number | null {
  const n = /^\d{1,5}$/.test(text.trim()) ? Number(text) : 0;
  return n >= 1 && n <= 65535 ? n : null;
}

export function PortsDialog() {
  const dialog = useTunnels((s) => s.dialog);
  const host = useHosts((s) => s.hosts.find((h) => h.id === dialog));
  const open = dialog !== undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && useTunnels.getState().closeDialog()}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {tr("Port forwarding")}
            {host && (
              <Badge variant="outline" className="font-mono">
                {host.alias}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Reach a service that only the server can see, such as its database, from a port on this computer. The traffic goes through SSH.",
            )}
          </DialogDescription>
        </DialogHeader>
        {open && <PortsBody key={dialog} only={host} />}
      </DialogContent>
    </Dialog>
  );
}

function PortsBody({ only }: { only?: Host }) {
  const all = useHosts((s) => s.hosts);
  const tunnels = useTunnels((s) => s.tunnels);
  const hosts = only ? [only] : all;
  const [draft, setDraft] = useState(() => emptyDraft(hosts[0]?.id ?? ""));

  const saved = hosts.flatMap((h) =>
    (h.forwards ?? []).map((f) => ({ host: h, forward: f })),
  );
  const fromAgents = tunnels.filter(
    (t) => t.agent !== null && hosts.some((h) => h.id === t.hostId),
  );

  if (hosts.length === 0)
    return (
      <p className="px-5 pb-6 text-center text-[13px] text-muted-foreground">
        {tr("Add a host first.")}
      </p>
    );

  return (
    <div className="space-y-4 overflow-y-auto px-5 pb-5">
      {saved.length + fromAgents.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {saved.map(({ host, forward }) => (
            <ForwardRow
              key={forward.id}
              host={host}
              forward={forward}
              showHost={!only}
              tunnel={tunnels.find((t) => t.id === forward.id)}
              onEdit={() =>
                setDraft({
                  id: forward.id,
                  hostId: host.id,
                  name: forward.name,
                  kind: forward.target ? "service" : "socks",
                  localPort: String(forward.localPort),
                  host: forward.target?.host ?? "127.0.0.1",
                  port: String(forward.target?.port ?? ""),
                })
              }
              onDeleted={() =>
                setDraft((d) => (d.id === forward.id ? emptyDraft(host.id) : d))
              }
            />
          ))}
          {fromAgents.map((t) => (
            <li key={t.id}>
              <Row
                forward={t}
                tunnel={t}
                hostAlias={
                  only ? undefined : all.find((h) => h.id === t.hostId)?.alias
                }
              >
                <CloseButton id={t.id} />
              </Row>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          {tr("No forwarded ports yet. Add one below.")}
        </p>
      )}
      <ForwardForm
        draft={draft}
        setDraft={setDraft}
        hosts={only ? undefined : all}
      />
    </div>
  );
}

function Row({
  forward,
  tunnel,
  hostAlias,
  children,
}: {
  forward: Forward;
  tunnel?: Tunnel;
  hostAlias?: string;
  children: React.ReactNode;
}) {
  const address = localAddress(forward);
  return (
    <>
      <div className="flex items-center gap-2 px-3 py-2">
        <span
          className={cn(
            "size-2 shrink-0 rounded-full",
            !tunnel
              ? "bg-muted-foreground/40"
              : tunnel.error
                ? "bg-warning"
                : "bg-success",
          )}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <span className="truncate">
              {forward.name || targetAddress(forward)}
            </span>
            {hostAlias && (
              <Badge variant="outline" className="font-mono">
                {hostAlias}
              </Badge>
            )}
            {tunnel?.agent && (
              <Badge title={tr("Opened by an AI agent")}>
                <Bot className="size-3" /> {tunnel.agent}
              </Badge>
            )}
            {tunnel?.expires && (
              <span className="shrink-0 text-[11.5px] font-normal text-muted-foreground">
                {tr("closes at {time}", {
                  time: new Date(tunnel.expires).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })}
              </span>
            )}
          </p>
          <p className="truncate font-mono text-[11.5px] text-muted-foreground">
            {address} → {targetAddress(forward)}
          </p>
        </div>
        <Button
          size="icon-xs"
          variant="ghost"
          title={tr("Copy the local address")}
          aria-label={tr("Copy the local address")}
          onClick={() =>
            void navigator.clipboard.writeText(address).then(
              () => toast.success(tr("Copied {text}", { text: address })),
              () => toast.error(tr("Could not copy")),
            )
          }
        >
          <Copy />
        </Button>
        {children}
      </div>
      {tunnel?.error && (
        <p className="flex items-start gap-1.5 px-3 pb-2 text-xs text-warning">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{trError(tunnel.error)}</span>
        </p>
      )}
    </>
  );
}

function CloseButton({ id }: { id: string }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-6 px-2 text-[11.5px]"
      onClick={() =>
        void closeTunnel(id).catch((e: unknown) => toast.error(trError(e)))
      }
    >
      <PowerOff className="size-3.5" /> {tr("Turn off")}
    </Button>
  );
}

function ForwardRow({
  host,
  forward,
  showHost,
  tunnel,
  onEdit,
  onDeleted,
}: {
  host: Host;
  forward: Forward;
  showHost: boolean;
  tunnel?: Tunnel;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<TunnelFailure | null>(null);
  const label = forward.name || targetAddress(forward);

  const open = async (approval?: { fingerprint: string; replace: boolean }) => {
    setBusy(true);
    setFailure(null);
    setFailure(await openTunnel(host.id, forward.id, approval));
    setBusy(false);
  };
  const switchPort = async (localPort: number) => {
    try {
      await saveForward(host.id, { ...forward, localPort });
    } catch (e) {
      toast.error(trError(e));
      return;
    }
    await open();
  };

  return (
    <li>
      <Row
        forward={forward}
        tunnel={tunnel}
        hostAlias={showHost ? host.alias : undefined}
      >
        {tunnel ? (
          <CloseButton id={forward.id} />
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-[11.5px]"
            disabled={busy}
            onClick={() => void open()}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Power className="size-3.5" />
            )}
            {tr("Turn on")}
          </Button>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          disabled={busy}
          aria-label={tr("Edit {name}", { name: label })}
          onClick={onEdit}
        >
          <Pencil />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          disabled={busy}
          aria-label={tr("Delete {name}", { name: label })}
          onClick={() =>
            void deleteForward(host.id, forward.id).then(
              onDeleted,
              (e: unknown) => toast.error(trError(e)),
            )
          }
        >
          <Trash2 />
        </Button>
      </Row>
      {failure && !tunnel && (
        <div className="px-3 pb-2.5">
          {failure.status === "port-busy" ? (
            <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[13px]">
              <TriangleAlert className="size-4 shrink-0 text-warning" />
              <span className="flex-1">
                {tr(
                  "Port {port} is not available: another program uses it, or the system reserves it.",
                  { port: failure.port },
                )}
              </span>
              {failure.free !== null && (
                <Button
                  size="sm"
                  onClick={() => failure.free && void switchPort(failure.free)}
                >
                  {tr("Use {port}", { port: failure.free })}
                </Button>
              )}
            </div>
          ) : (
            <TestResult
              test={{ state: "done", outcome: failure }}
              onTrust={(fingerprint, replace = false) =>
                void open({ fingerprint, replace })
              }
            />
          )}
        </div>
      )}
    </li>
  );
}

function ForwardForm({
  draft,
  setDraft,
  hosts,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  /** Hosts to choose from; absent when the dialog is about one host. */
  hosts?: Host[];
}) {
  const [saving, setSaving] = useState(false);
  const editing = draft.id !== undefined;
  const socks = draft.kind === "socks";
  const port = parsePort(draft.port);
  // An empty local port takes the suggested one.
  const suggested = socks ? 1080 : port && port < 55536 ? port + 10000 : null;
  const localPort = draft.localPort.trim()
    ? parsePort(draft.localPort)
    : suggested;
  const valid = localPort && (socks || (port && draft.host.trim()));
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  const submit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    try {
      await saveForward(draft.hostId, {
        id: draft.id,
        name: draft.name,
        localPort,
        target: socks || !port ? null : { host: draft.host.trim(), port },
      });
      setDraft(emptyDraft(draft.hostId));
    } catch (e) {
      toast.error(trError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-3 rounded-lg border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Label>{editing ? tr("Edit port") : tr("New port")}</Label>
      {hosts && !editing && (
        <Select
          value={draft.hostId}
          onValueChange={(hostId) => set({ hostId })}
        >
          <SelectTrigger aria-label={tr("Host")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {hosts.map((h) => (
              <SelectItem key={h.id} value={h.id}>
                {h.alias}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Segmented
        value={draft.kind}
        options={[
          { value: "service", label: tr("One service") },
          { value: "socks", label: tr("SOCKS5 proxy") },
        ]}
        onChange={(kind) => set({ kind })}
      />
      <Input
        value={draft.name}
        onChange={(e) => set({ name: e.target.value })}
        placeholder={tr("Name, e.g. MySQL")}
        aria-label={tr("Name")}
        maxLength={60}
      />
      <div className="grid grid-cols-[1fr_6rem_8rem] gap-2">
        {!socks && (
          <>
            <Field label={tr("Address on the server")}>
              <Input
                value={draft.host}
                onChange={(e) => set({ host: e.target.value })}
                placeholder="127.0.0.1"
                className="font-mono"
              />
            </Field>
            <Field label={tr("Port")}>
              <Input
                value={draft.port}
                onChange={(e) => set({ port: e.target.value })}
                placeholder="3306"
                inputMode="numeric"
                className="font-mono"
              />
            </Field>
          </>
        )}
        <Field label={tr("Port here")}>
          <Input
            value={draft.localPort}
            onChange={(e) => set({ localPort: e.target.value })}
            placeholder={String(suggested ?? 13306)}
            inputMode="numeric"
            className="font-mono"
          />
        </Field>
      </div>
      <p className="text-[11.5px] text-muted-foreground">
        {socks
          ? tr(
              "Programs set to use this proxy reach everything the server can reach, with the server's address.",
            )
          : tr(
              "Only programs on this computer can use the port. 127.0.0.1 is the server itself.",
            )}
      </p>
      <div className="flex justify-end gap-2">
        {editing && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setDraft(emptyDraft(draft.hostId))}
          >
            {tr("Cancel")}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!valid || saving}>
          {editing ? (
            tr("Save")
          ) : (
            <>
              <Plus /> {tr("Add port")}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="block truncate text-xs text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

/** Status bar button; shown while a tunnel is open. */
export function PortsButton() {
  const tunnels = useTunnels((s) => s.tunnels);
  if (tunnels.length === 0) return null;
  return (
    <button
      type="button"
      title={tr("Port forwarding")}
      onClick={() => useTunnels.getState().openDialog(null)}
      className={cn(
        "flex items-center gap-1.5 rounded px-1 hover:bg-accent hover:text-foreground",
        tunnels.some((t) => t.error) && "text-warning",
      )}
    >
      <Cable className="size-3" />
      {tr("{n} port(s) open", { n: tunnels.length })}
    </button>
  );
}
