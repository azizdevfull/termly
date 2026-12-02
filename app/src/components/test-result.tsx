import {
  CheckCircle2,
  KeyRound,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TestOutcome } from "@/lib/hosts";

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
  onTrust: (fingerprint: string) => void;
}) {
  if (test.state === "idle") return null;
  if (test.state === "busy")
    return (
      <div className="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Connecting…
      </div>
    );

  const o = test.outcome;
  switch (o.status) {
    case "ok":
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-[13px]">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
          <div className="min-w-0">
            <p className="font-medium">Connected in {o.latencyMs} ms</p>
            <p className="truncate text-xs text-muted-foreground">
              via {o.authMethod}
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
                  ? `First connection to jump host ${o.via}`
                  : "First connection to this server"}
              </p>
              <p className="text-xs text-muted-foreground">
                Check that this {o.algorithm} fingerprint matches the server
                before trusting it.
              </p>
              <p className="mt-1.5 rounded bg-background/60 px-2 py-1 font-mono text-[11px] break-all">
                {o.fingerprint}
              </p>
            </div>
          </div>
          <div className="mt-2 flex justify-end">
            <Button size="sm" onClick={() => onTrust(o.fingerprint)}>
              Trust and connect
            </Button>
          </div>
        </div>
      );
    case "host-key-changed":
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-[13px]">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="font-medium text-destructive">
              {o.via
                ? `Key of jump host ${o.via} has changed`
                : "Server key has changed"}
            </p>
            <p className="text-xs text-muted-foreground">
              The server presents a different key than the one recorded. This
              can mean someone is intercepting the connection. Termly will not
              connect. If the server was reinstalled, remove its old entry from
              known_hosts.
            </p>
            <p className="mt-1.5 font-mono text-[11px] break-all text-muted-foreground">
              {o.algorithm} {o.fingerprint}
            </p>
          </div>
        </div>
      );
    case "auth-failed":
      return (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[13px]">
          <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="font-medium">Server refused the login</p>
            {o.tried.length > 0 && (
              <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                {o.tried.map((t) => (
                  <li key={t} className="break-all">
                    • {t}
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
            <p className="font-medium">Could not connect</p>
            <p className="text-xs break-words text-muted-foreground">
              {o.message}
            </p>
          </div>
        </div>
      );
  }
}
