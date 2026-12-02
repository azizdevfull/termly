import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Eye, EyeOff, Loader2, Plug, Server } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/misc";
import { TestResult, type TestState } from "@/components/test-result";
import {
  useHosts,
  type AuthMethod,
  type Host,
  type HostInput,
  testHost,
  type PermissionLevel,
} from "@/lib/hosts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { folderNames } from "@/lib/folders";
import { isMobile } from "@/lib/platform";
import { cn } from "@/lib/utils";

type AuthKind = AuthMethod["kind"];

interface Form {
  alias: string;
  address: string;
  port: string;
  user: string;
  authKind: AuthKind;
  keyPath: string;
  tags: string;
  folder: string;
  /** Jump host id, or "none". */
  jump: string;
  permission: PermissionLevel;
}

const blank: Form = {
  alias: "",
  address: "",
  port: "22",
  user: "root",
  // Phones have no ~/.ssh, so a password is the usual start there.
  authKind: isMobile ? "password" : "private-key",
  keyPath: "~/.ssh/id_ed25519",
  tags: "",
  folder: "",
  jump: "none",
  permission: "ask",
};

function fromHost(h: Host): Form {
  return {
    alias: h.alias,
    address: h.address,
    port: String(h.port),
    user: h.user,
    authKind: h.auth.kind,
    keyPath: h.auth.kind === "private-key" ? h.auth.path : blank.keyPath,
    tags: h.tags.join(", "),
    folder: h.folder ?? "",
    jump: h.jump ?? "none",
    permission: h.permission,
  };
}

const AUTH_OPTIONS: { value: AuthKind; label: string }[] = [
  { value: "private-key", label: "Private key" },
  { value: "password", label: "Password" },
  // No ssh-agent or ~/.ssh keys on a phone.
  ...(isMobile ? [] : [{ value: "agent" as const, label: "Agent / default" }]),
];

const PERMISSION_OPTIONS: {
  value: PermissionLevel;
  label: string;
  hint: string;
}[] = [
  {
    value: "read-only",
    label: "Read-only",
    hint: "Agents can only look: metrics, logs, status. Nothing that changes the server.",
  },
  {
    value: "ask",
    label: "Ask",
    hint: "Every change an agent wants to make waits for your approval.",
  },
  {
    value: "auto",
    label: "Auto",
    hint: "Safe changes run on their own; dangerous commands still wait for you.",
  },
];

/**
 * Phones have no ~/.ssh: the picked file is copied into the app and that
 * copy's path is used.
 */
function importKeyFile(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file
        .text()
        .then((content) =>
          invoke<string>("key_import", { name: file.name, content }),
        )
        .then(resolve, reject);
    };
    input.click();
  });
}

/** File picker opening in ~/.ssh; WSL keys are under \\wsl.localhost. */
async function pickKeyFile(): Promise<string | null> {
  if (!isTauri()) return null;
  if (isMobile) return importKeyFile();
  const [{ open }, { homeDir, join }] = await Promise.all([
    import("@tauri-apps/plugin-dialog"),
    import("@tauri-apps/api/path"),
  ]);
  const picked = await open({
    title: "Choose a private key",
    defaultPath: await join(await homeDir(), ".ssh"),
    multiple: false,
    directory: false,
  });
  return typeof picked === "string" ? picked : null;
}

function Field({
  label,
  children,
  className,
  hint,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  hint?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label>{label}</Label>
      {children}
      {hint && (
        <span className="text-[11px] text-muted-foreground">{hint}</span>
      )}
    </div>
  );
}

function SecretInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="pr-8"
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Hide" : "Show"}
        className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function HostDialog() {
  const editing = useHosts((s) => s.editing);
  const { closeEditor } = useHosts.getState();
  return (
    <Dialog
      open={editing !== undefined}
      onOpenChange={(o) => !o && closeEditor()}
    >
      <DialogContent className="max-w-[560px]">
        {editing !== undefined && (
          // A fresh form per host, so its fields start from that host.
          <HostForm key={editing?.id ?? "new"} editing={editing} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function HostForm({ editing }: { editing: Host | null }) {
  const allHosts = useHosts((s) => s.hosts);
  const folders = useMemo(() => folderNames(allHosts, []), [allHosts]);
  const jumpCandidates = useMemo(
    () => allHosts.filter((h) => h.id !== editing?.id),
    [allHosts, editing?.id],
  );
  const { save, closeEditor } = useHosts.getState();
  const [form, setForm] = useState<Form>(() =>
    editing
      ? fromHost(editing)
      : { ...blank, folder: useHosts.getState().draftFolder ?? "" },
  );
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestState>({ state: "idle" });

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const port = Number(form.port);
  const portValid = Number.isInteger(port) && port > 0 && port < 65536;
  const needsPassword =
    form.authKind === "password" && !editing?.hasPassword && !password;
  const canSave =
    form.alias.trim() &&
    form.address.trim() &&
    form.user.trim() &&
    portValid &&
    (form.authKind !== "private-key" || form.keyPath.trim()) &&
    !needsPassword;

  const authOf = (): AuthMethod =>
    form.authKind === "private-key"
      ? { kind: "private-key", path: form.keyPath.trim() }
      : { kind: form.authKind };

  const canTest =
    form.address.trim() && form.user.trim() && portValid && !needsPassword;

  async function runTest(acceptFingerprint?: string, replaceKey?: boolean) {
    if (!canTest || test.state === "busy") return;
    setTest({ state: "busy" });
    try {
      const outcome = await testHost({
        id: editing?.id,
        address: form.address,
        port,
        user: form.user,
        auth: authOf(),
        password: form.authKind === "password" ? password : undefined,
        passphrase: form.authKind === "private-key" ? passphrase : undefined,
        acceptFingerprint,
        replaceKey,
        jump: form.jump === "none" ? null : form.jump,
      });
      setTest({ state: "done", outcome });
    } catch (e) {
      setTest({
        state: "done",
        outcome: { status: "error", message: String(e) },
      });
    }
  }

  // "Test connection" from the host list opens the editor and tests at once.
  const autoTested = useRef(false);
  useEffect(() => {
    if (autoTested.current || !useHosts.getState().autoTest) return;
    autoTested.current = true;
    void runTest();
  });

  async function submit() {
    if (!canSave || busy) return;
    const auth = authOf();
    const input: HostInput = {
      id: editing?.id,
      alias: form.alias,
      address: form.address,
      port,
      user: form.user,
      auth,
      tags: form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      permission: form.permission,
      folder: form.folder.trim() || null,
      jump: form.jump === "none" ? null : form.jump,
    };
    if (form.authKind === "password" && password) input.password = password;
    if (form.authKind === "private-key" && passphrase)
      input.passphrase = passphrase;

    setBusy(true);
    try {
      const host = await save(input);
      toast.success(editing ? `Saved ${host.alias}` : `Added ${host.alias}`);
      closeEditor();
    } catch (e) {
      toast.error("Could not save host", { description: String(e) });
    } finally {
      setBusy(false);
    }
  }

  const permissionHint = PERMISSION_OPTIONS.find(
    (o) => o.value === form.permission,
  )?.hint;

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-400 text-white shadow-sm">
          <Server className="size-5" />
        </span>
        <div>
          <DialogTitle>
            {editing ? `Edit ${editing.alias}` : "New host"}
          </DialogTitle>
          <DialogDescription>
            {isMobile
              ? "Passwords and passphrases stay in this app's private storage."
              : "Passwords and passphrases go to the OS keychain, never to agents."}
          </DialogDescription>
        </div>
      </DialogHeader>

      <form
        id="host-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="max-h-[62vh] space-y-4 overflow-y-auto px-5 pb-1"
      >
        <div className="grid grid-cols-6 gap-3">
          <Field
            label="Alias"
            className="col-span-6"
            hint="The name agents use for this server. Letters, digits, - _ ."
          >
            <Input
              value={form.alias}
              onChange={(e) => set("alias", e.target.value)}
              placeholder="prod-api"
              autoFocus
            />
          </Field>
          <Field label="Address" className="col-span-4">
            <Input
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              placeholder="203.0.113.10 or server.example.com"
              className="font-mono"
            />
          </Field>
          <Field label="Port" className="col-span-2">
            <Input
              value={form.port}
              onChange={(e) => set("port", e.target.value)}
              inputMode="numeric"
              aria-invalid={!portValid}
              className="font-mono"
            />
          </Field>
          <Field label="User" className="col-span-2">
            <Input
              value={form.user}
              onChange={(e) => set("user", e.target.value)}
              placeholder="root"
            />
          </Field>
          <Field label="Authentication" className="col-span-4">
            <Segmented
              value={form.authKind}
              options={AUTH_OPTIONS}
              onChange={(v) => set("authKind", v)}
            />
          </Field>

          {form.authKind === "private-key" && (
            <>
              <Field label="Private key file" className="col-span-4">
                <div className="flex gap-1.5">
                  <Input
                    value={form.keyPath}
                    onChange={(e) => set("keyPath", e.target.value)}
                    placeholder={
                      isMobile
                        ? "Tap Browse to import a key"
                        : "~/.ssh/id_ed25519"
                    }
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() =>
                      void pickKeyFile().then(
                        (path) => path && set("keyPath", path),
                        (e: unknown) =>
                          toast.error("Could not use that key", {
                            description: String(e),
                          }),
                      )
                    }
                  >
                    Browse…
                  </Button>
                </div>
              </Field>
              <Field
                label="Passphrase"
                className="col-span-2"
                hint={editing?.hasPassphrase ? "Stored" : "Optional"}
              >
                <SecretInput
                  value={passphrase}
                  onChange={setPassphrase}
                  placeholder={
                    editing?.hasPassphrase ? "•••••• (unchanged)" : ""
                  }
                />
              </Field>
            </>
          )}
          {form.authKind === "password" && (
            <Field label="Password" className="col-span-6">
              <SecretInput
                value={password}
                onChange={setPassword}
                placeholder={editing?.hasPassword ? "•••••• (unchanged)" : ""}
              />
            </Field>
          )}
          {form.authKind === "agent" && (
            <p className="col-span-6 text-[11px] text-muted-foreground">
              Like the ssh command: keys in ssh-agent (or Pageant / OpenSSH
              agent on Windows) first, then{" "}
              <span className="font-mono">~/.ssh/id_ed25519</span>,{" "}
              <span className="font-mono">id_ecdsa</span>,{" "}
              <span className="font-mono">id_rsa</span>.
            </p>
          )}

          <Field
            label="Folder"
            className="col-span-3"
            hint="Groups hosts in the list"
          >
            <Input
              value={form.folder}
              onChange={(e) => set("folder", e.target.value)}
              placeholder="none"
              maxLength={64}
              list="host-folders"
            />
            <datalist id="host-folders">
              {folders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </Field>
          <Field
            label="Tags"
            className="col-span-3"
            hint="Comma separated, e.g. prod, eu"
          >
            <Input
              value={form.tags}
              onChange={(e) => set("tags", e.target.value)}
              placeholder="prod, api"
            />
          </Field>
          <Field
            label="Jump host"
            className="col-span-6"
            hint="Connect through another saved host first, like ssh -J (bastion)"
          >
            <Select value={form.jump} onValueChange={(v) => set("jump", v)}>
              <SelectTrigger aria-label="Jump host">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Direct connection</SelectItem>
                {jumpCandidates.length > 0 && <SelectSeparator />}
                {jumpCandidates.map((h) => (
                  <SelectItem key={h.id} value={h.id}>
                    {h.alias}
                    <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                      {h.user}@{h.address}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {/* Agents connect to Termly on a computer, not on a phone. */}
        {!isMobile && (
          <div className="rounded-lg border bg-muted/30 p-3">
            <Field label="AI agent access" hint={permissionHint}>
              <Segmented
                value={form.permission}
                options={PERMISSION_OPTIONS}
                onChange={(v) => set("permission", v)}
              />
            </Field>
          </div>
        )}
        <TestResult
          test={test}
          onTrust={(fp, replace) => void runTest(fp, replace)}
        />
      </form>

      <DialogFooter className="justify-between">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void runTest()}
          disabled={!canTest || test.state === "busy"}
        >
          {test.state === "busy" ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Plug />
          )}
          Test connection
        </Button>
        <span className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={closeEditor}>
            Cancel
          </Button>
          <Button
            size="sm"
            type="submit"
            form="host-form"
            disabled={!canSave || busy}
          >
            {busy && <Loader2 className="animate-spin" />}
            {editing ? "Save" : "Add host"}
          </Button>
        </span>
      </DialogFooter>
    </>
  );
}
