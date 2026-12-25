import { useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TestOutcome } from "@/lib/hosts";
import { tr, trError, trRich } from "@/lib/i18n";

export type TestState =
  | { state: "idle" }
  | { state: "busy" }
  | { state: "done"; outcome: TestOutcome };

/** Inline result of a connection test, including the host-key trust prompt. */
export function TestResult({
  test,
  onTrust,
}: {
  test: TestState;
  /** `replace`: the key replaces a changed one the user chose to drop. */
  onTrust: (fingerprint: string, replace?: boolean) => void;
}) {
  if (test.state === "idle") return null;
  if (test.state === "busy")
    return (
      <div className="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {tr("Connecting…")}
      </div>
    );

  const o = test.outcome;
  switch (o.status) {
    case "ok":
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-[13px]">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
          <div className="min-w-0">
            <p className="font-medium">
              {tr("Connected in {ms} ms", { ms: o.latencyMs })}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {tr("via {method}", { method: trError(o.authMethod) })}
            </p>
            {o.server && (
              <p className="truncate font-mono text-[11px] text-muted-foreground">
                {o.server}
              </p>
            )}
          </div>
        </div>
      );
    case "unknown-host-key":
      return (
        <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-[13px]">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {o.via
                  ? tr("First connection to jump host {name}", { name: o.via })
                  : tr("First connection to this server")}
              </p>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "Check that this {algorithm} fingerprint matches the server before trusting it.",
                  { algorithm: o.algorithm },
                )}
              </p>
              <p className="mt-1.5 rounded bg-background/60 px-2 py-1 font-mono text-[11px] break-all">
                {o.fingerprint}
              </p>
            </div>
          </div>
          <div className="mt-2 flex justify-end">
            <Button size="sm" onClick={() => onTrust(o.fingerprint)}>
              {tr("Trust and connect")}
            </Button>
          </div>
        </div>
      );
    case "host-key-changed":
      return <KeyChanged outcome={o} onTrust={onTrust} />;
    case "auth-failed":
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[13px]">
          <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="font-medium">{tr("Server refused the login")}</p>
            {o.tried.length > 0 && (
              <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                {o.tried.map((t) => (
                  <li key={t} className="break-all">
                    • {trError(t)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      );
    case "error":
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[13px]">
          <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="font-medium">{tr("Could not connect")}</p>
            <p className="text-xs break-words text-muted-foreground">
              {trError(o.message)}
            </p>
          </div>
        </div>
      );
  }
}

function KeyChanged({
  outcome: o,
  onTrust,
}: {
  outcome: Extract<TestOutcome, { status: "host-key-changed" }>;
  onTrust: (fingerprint: string, replace?: boolean) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-[13px]">
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-destructive">
            {o.via
              ? tr("Key of jump host {name} has changed", { name: o.via })
              : tr("Server key has changed")}
          </p>
          <p className="text-xs text-muted-foreground">
            {tr(
              "The server presents a different key than the one recorded. This can mean someone is intercepting the connection, so Termly did not connect. It is expected only after the server was reinstalled or its SSH keys were regenerated.",
            )}
          </p>
          <p className="mt-1.5 rounded bg-background/60 px-2 py-1 font-mono text-[11px] break-all">
            {o.algorithm} {o.fingerprint}
          </p>
        </div>
      </div>
      {confirming ? (
        <div className="mt-2.5 space-y-2 border-t border-destructive/30 pt-2.5">
          <p className="text-xs">
            {trRich(
              "Replace the key only if you know why it changed. If you can, compare the fingerprint above with the server's own ({command} on its host key). Termly records the new key in its own file; your ~/.ssh/known_hosts is not changed.",
              { command: <span className="font-mono">ssh-keygen -lf</span> },
            )}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirming(false)}
            >
              {tr("Cancel")}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => onTrust(o.fingerprint, true)}
            >
              {tr("Replace key and connect")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex justify-end">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirming(true)}
          >
            {tr("The server was reinstalled…")}
          </Button>
        </div>
      )}
    </div>
  );
}
