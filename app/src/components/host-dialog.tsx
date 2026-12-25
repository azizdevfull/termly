import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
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
  type SudoMode,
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
import { cn } from "@/lib/utils";
import { tr, trError, trRich, type TextKey } from "@/lib/i18n";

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
  sudo: SudoMode;
}

const blank: Form = {
  alias: "",
  address: "",
  port: "22",
  user: "root",
  authKind: "private-key",
  keyPath: "~/.ssh/id_ed25519",
  tags: "",
  folder: "",
  jump: "none",
  permission: "ask",
  sudo: "no-password",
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
    sudo: h.sudo ?? "no-password",
  };
}

const AUTH_OPTIONS: { value: AuthKind; label: TextKey }[] = [
  { value: "private-key", label: "Private key" },
  { value: "password", label: "Password" },
  { value: "agent", label: "Agent / default" },
];

const PERMISSION_OPTIONS: {
  value: PermissionLevel;
  label: TextKey;
  hint: TextKey;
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

const SUDO_HINT: Record<SudoMode, TextKey> = {
  "no-password":
    "Root commands work only where sudo needs no password (NOPASSWD in sudoers).",
  "login-password": "sudo gets the login password. Agents never see it.",
  password: "sudo gets this password. Agents never see it.",
};

/** The sudo modes that fit an auth method: "login" needs a login password. */
function sudoOptions(authKind: AuthKind): { value: SudoMode; label: string }[] {
  return [
    { value: "no-password", label: tr("No password") },
    ...(authKind === "password"
      ? [{ value: "login-password" as const, label: tr("Login password") }]
      : []),
    { value: "password", label: tr("Sudo password") },
  ];
}

/** File picker opening in ~/.ssh; WSL keys are under \\wsl.localhost. */
async function pickKeyFile(): Promise<string | null> {
  if (!isTauri()) return null;
  const [{ open }, { homeDir, join }] = await Promise.all([
    import("@tauri-apps/plugin-dialog"),
    import("@tauri-apps/api/path"),
  ]);
  const picked = await open({
    title: tr("Choose a private key"),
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
        aria-label={show ? tr("Hide") : tr("Show")}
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
  const [sudoPassword, setSudoPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestState>({ state: "idle" });

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const port = Number(form.port);
  const portValid = Number.isInteger(port) && port > 0 && port < 65536;
  const needsPassword =
    form.authKind === "password" && !editing?.hasPassword && !password;
  const isRoot = form.user.trim() === "root";
  // "Login password" only fits password logins; otherwise fall back.
  const sudo: SudoMode =
    form.sudo === "login-password" && form.authKind !== "password"
      ? "no-password"
      : form.sudo;
  const needsSudoPassword =
    !isRoot &&
    sudo === "password" &&
    !(editing?.hasSudoPassword && editing.sudo === "password") &&
    !sudoPassword;
  const sudoPasswordInvalid = /[\r\n]/.test(sudoPassword);
  const canSave =
    form.alias.trim() &&
    form.address.trim() &&
    form.user.trim() &&
    portValid &&
    (form.authKind !== "private-key" || form.keyPath.trim()) &&
    !needsPassword &&
    !needsSudoPassword &&
    !sudoPasswordInvalid;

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
      sudo: isRoot ? "no-password" : sudo,
    };
    if (input.sudo === "password" && sudoPassword)
      input.sudoPassword = sudoPassword;
    if (form.authKind === "password" && password) input.password = password;
    if (form.authKind === "private-key" && passphrase)
      input.passphrase = passphrase;

    setBusy(true);
    try {
      const host = await save(input);
      toast.success(
        editing
          ? tr("Saved {name}", { name: host.alias })
          : tr("Added {name}", { name: host.alias }),
      );
      closeEditor();
    } catch (e) {
      toast.error(tr("Could not save host"), { description: trError(e) });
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
            {editing
              ? tr("Edit {name}", { name: editing.alias })
              : tr("New host")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Passwords and passphrases go to the OS keychain, never to agents.",
            )}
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
            label={tr("Alias")}
            className="col-span-6"
            hint={tr(
              "The name agents use for this server. Letters, digits, - _ .",
            )}
          >
            <Input
              value={form.alias}
              onChange={(e) => set("alias", e.target.value)}
              placeholder="prod-api"
              autoFocus
            />
          </Field>
          <Field label={tr("Address")} className="col-span-4">
            <Input
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              placeholder={tr("203.0.113.10 or server.example.com")}
              className="font-mono"
            />
          </Field>
          <Field label={tr("Port")} className="col-span-2">
            <Input
              value={form.port}
              onChange={(e) => set("port", e.target.value)}
              inputMode="numeric"
              aria-invalid={!portValid}
              className="font-mono"
            />
          </Field>
          <Field label={tr("User")} className="col-span-2">
            <Input
              value={form.user}
              onChange={(e) => set("user", e.target.value)}
              placeholder="root"
            />
          </Field>
          <Field label={tr("Authentication")} className="col-span-4">
            <Segmented
              value={form.authKind}
              options={AUTH_OPTIONS.map((o) => ({ ...o, label: tr(o.label) }))}
              onChange={(v) => set("authKind", v)}
            />
          </Field>

          {form.authKind === "private-key" && (
            <>
              <Field label={tr("Private key file")} className="col-span-4">
                <div className="flex gap-1.5">
                  <Input
                    value={form.keyPath}
                    onChange={(e) => set("keyPath", e.target.value)}
                    placeholder="~/.ssh/id_ed25519"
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
                      )
                    }
                  >
                    {tr("Browse…")}
                  </Button>
                </div>
              </Field>
              <Field
                label={tr("Passphrase")}
                className="col-span-2"
                hint={editing?.hasPassphrase ? tr("Stored") : tr("Optional")}
              >
                <SecretInput
                  value={passphrase}
                  onChange={setPassphrase}
                  placeholder={
                    editing?.hasPassphrase ? tr("•••••• (unchanged)") : ""
                  }
                />
              </Field>
            </>
          )}
          {form.authKind === "password" && (
            <Field label={tr("Password")} className="col-span-6">
              <SecretInput
                value={password}
                onChange={setPassword}
                placeholder={
                  editing?.hasPassword ? tr("•••••• (unchanged)") : ""
                }
              />
            </Field>
          )}
          {form.authKind === "agent" && (
            <p className="col-span-6 text-[11px] text-muted-foreground">
              {trRich(
                "Like the ssh command: keys in ssh-agent (or Pageant / OpenSSH agent on Windows) first, then {keys}.",
                {
                  keys: (
                    <span className="font-mono">
                      ~/.ssh/id_ed25519, id_ecdsa, id_rsa
                    </span>
                  ),
                },
              )}
            </p>
          )}

          <Field
            label={tr("Folder")}
            className="col-span-3"
            hint={tr("Groups hosts in the list")}
          >
            <Input
              value={form.folder}
              onChange={(e) => set("folder", e.target.value)}
              placeholder={tr("none")}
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
            label={tr("Tags")}
            className="col-span-3"
            hint={tr("Comma separated, e.g. prod, eu")}
          >
            <Input
              value={form.tags}
              onChange={(e) => set("tags", e.target.value)}
              placeholder="prod, api"
            />
          </Field>
          <Field
            label={tr("Jump host")}
            className="col-span-6"
            hint={tr(
              "Connect through another saved host first, like ssh -J (bastion)",
            )}
          >
            <Select value={form.jump} onValueChange={(v) => set("jump", v)}>
              <SelectTrigger aria-label={tr("Jump host")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{tr("Direct connection")}</SelectItem>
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

        <div className="rounded-lg border bg-muted/30 p-3">
          <Field
            label={tr("AI agent access")}
            hint={permissionHint && tr(permissionHint)}
          >
            <Segmented
              value={form.permission}
              options={PERMISSION_OPTIONS.map((o) => ({
                value: o.value,
                label: tr(o.label),
              }))}
              onChange={(v) => set("permission", v)}
            />
          </Field>
          {isRoot ? (
            <p className="mt-3 text-[11px] text-muted-foreground">
              {tr("Logs in as root, so agents need no sudo here.")}
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-6 gap-3">
              <Field
                label={tr("Root commands (sudo)")}
                className="col-span-6"
                hint={`${tr(SUDO_HINT[sudo])} ${tr("Changes an agent asks to make as root always wait for your approval.")}`}
              >
                <Segmented
                  value={sudo}
                  options={sudoOptions(form.authKind)}
                  onChange={(v) => set("sudo", v)}
                />
              </Field>
              {sudo === "password" && (
                <Field
                  label={tr("Sudo password")}
                  className="col-span-6"
                  hint={
                    sudoPasswordInvalid
                      ? tr("A password cannot contain a line break")
                      : tr("Kept in the OS keychain")
                  }
                >
                  <SecretInput
                    value={sudoPassword}
                    onChange={setSudoPassword}
                    placeholder={
                      editing?.hasSudoPassword && editing.sudo === "password"
                        ? tr("•••••• (unchanged)")
                        : ""
                    }
                  />
                </Field>
              )}
            </div>
          )}
        </div>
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
          {tr("Test connection")}
        </Button>
        <span className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={closeEditor}>
            {tr("Cancel")}
          </Button>
          <Button
            size="sm"
            type="submit"
            form="host-form"
            disabled={!canSave || busy}
          >
            {busy && <Loader2 className="animate-spin" />}
            {editing ? tr("Save") : tr("Add host")}
          </Button>
        </span>
      </DialogFooter>
    </>
  );
}
