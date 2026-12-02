import { useEffect, type ReactNode } from "react";
import { Toaster, toast } from "sonner";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ClipboardPaste,
  KeyRound,
  Lock,
  Moon,
  Pencil,
  Plus,
  Settings,
  SquareChevronRight,
  SquareTerminal,
  Sun,
  TextCursorInput,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/brand";
import { AskDialog } from "@/components/ask-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { HostDialog } from "@/components/host-dialog";
import { openSettings, SettingsDialog } from "@/components/settings-dialog";
import { SnippetsDialog } from "@/components/snippets-dialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/misc";
import { authLabel, useHosts, type Host } from "@/lib/hosts";
import { useKeyBar } from "@/lib/keybar";
import { sendToPanes } from "@/lib/sessions";
import { useSnippets } from "@/lib/snippets";
import {
  activeTerminal,
  tabTitle,
  useTabs,
  type TerminalTab,
} from "@/lib/tabs";
import type { Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { TabView } from "@/views/tab-view";
import { WhatsNew } from "@/views/whats-new";

/** The phone layout: a host list, and one full-screen terminal at a time. */
export function MobileApp({
  theme,
  onToggleTheme,
  version,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  version: string | null;
}) {
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
  const current = tabs.find((t) => t.id === active);

  useEffect(() => {
    useHosts
      .getState()
      .load()
      .catch((e: unknown) =>
        toast.error("Could not load hosts", { description: String(e) }),
      );
  }, []);

  return (
    <TooltipProvider>
      <div className="flex h-dvh flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        {/* Terminals stay mounted while the host list shows, so they keep running. */}
        <div
          className={cn(
            "min-h-0 flex-1 flex-col",
            current?.kind === "terminal" ? "flex" : "hidden",
          )}
        >
          {current?.kind === "terminal" && <TerminalHeader tab={current} />}
          <div className="relative min-h-0 flex-1">
            {tabs.map(
              (t) =>
                t.kind === "terminal" && (
                  <div
                    key={t.id}
                    className={cn(
                      "absolute inset-0",
                      t.id !== active && "invisible",
                    )}
                  >
                    <TabView tab={t} visible={t.id === active} theme={theme} />
                  </div>
                ),
            )}
          </div>
          <KeyBar />
        </div>

        {current?.kind === "whats-new" && (
          <div className="flex min-h-0 flex-1 flex-col">
            <BackHeader title="What's new" />
            <div className="min-h-0 flex-1">
              <WhatsNew version={version} />
            </div>
          </div>
        )}

        {(!current || current.kind === "welcome") && (
          <HostsScreen
            theme={theme}
            onToggleTheme={onToggleTheme}
            version={version}
          />
        )}
      </div>
      <HostDialog />
      <ConfirmDialog />
      <AskDialog />
      <SettingsDialog theme={theme} />
      <SnippetsDialog />
      <Toaster
        theme={theme}
        position="top-center"
        richColors
        closeButton
        toastOptions={{ className: "font-sans" }}
      />
    </TooltipProvider>
  );
}

const goHome = () => useTabs.getState().setActive("welcome");

function BackHeader({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b bg-sidebar px-1.5">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Back to hosts"
        onClick={goHome}
      >
        <ChevronLeft className="size-5" />
      </Button>
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
        {title}
      </span>
      {children}
    </div>
  );
}

function TerminalHeader({ tab }: { tab: TerminalTab }) {
  return (
    <BackHeader title={tabTitle(tab)}>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Snippets"
        onClick={() => useSnippets.getState().openDialog(true)}
      >
        <TextCursorInput className="size-[18px]" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close this session"
        onClick={() => useTabs.getState().close(tab.id)}
      >
        <X className="size-5" />
      </Button>
    </BackHeader>
  );
}

// ---- Host list --------------------------------------------------------------

function HostsScreen({
  theme,
  onToggleTheme,
  version,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  version: string | null;
}) {
  const hosts = useHosts((s) => s.hosts);
  const loaded = useHosts((s) => s.loaded);
  const tabs = useTabs((s) => s.tabs);
  const open = tabs.filter((t): t is TerminalTab => t.kind === "terminal");

  const groups = new Map<string, Host[]>();
  for (const h of [...hosts].sort((a, b) => a.alias.localeCompare(b.alias))) {
    const key = h.folder ?? "";
    groups.set(key, [...(groups.get(key) ?? []), h]);
  }
  const folders = [...groups.keys()].sort((a, b) =>
    a === "" ? -1 : b === "" ? 1 : a.localeCompare(b),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b bg-sidebar px-4">
        <BrandMark />
        <span className="flex-1 text-[17px] font-semibold tracking-tight">
          Termly
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle theme"
          onClick={onToggleTheme}
        >
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Settings"
          onClick={openSettings}
        >
          <Settings />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-24">
        {open.length > 0 && (
          <Section title="Open sessions">
            {open.map((t) => (
              <Row
                key={t.id}
                icon={<SquareTerminal className="text-emerald-500" />}
                title={tabTitle(t)}
                subtitle="Tap to return"
                onOpen={() => useTabs.getState().setActive(t.id)}
                action={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Close ${tabTitle(t)}`}
                    onClick={() => useTabs.getState().close(t.id)}
                  >
                    <X />
                  </Button>
                }
              />
            ))}
          </Section>
        )}

        {loaded && hosts.length === 0 ? (
          <div className="mt-16 flex flex-col items-center gap-3 px-6 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <SquareChevronRight className="size-6" />
            </span>
            <p className="font-medium">No servers yet</p>
            <p className="text-[13px] text-muted-foreground">
              Add a server with its address and a password or private key.
            </p>
            <Button onClick={() => useHosts.getState().openEditor(null)}>
              <Plus /> Add a server
            </Button>
          </div>
        ) : (
          folders.map((f) => (
            <Section key={f || "-"} title={f || (open.length ? "Hosts" : "")}>
              {(groups.get(f) ?? []).map((h) => (
                <Row
                  key={h.id}
                  icon={h.auth.kind === "password" ? <Lock /> : <KeyRound />}
                  title={h.alias}
                  subtitle={`${h.user}@${h.address}${h.port === 22 ? "" : `:${h.port}`} · ${authLabel(h.auth)}`}
                  onOpen={() => useTabs.getState().openTerminal(h)}
                  action={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${h.alias}`}
                      onClick={() => useHosts.getState().openEditor(h)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                  }
                />
              ))}
            </Section>
          ))
        )}

        <button
          type="button"
          onClick={() => useTabs.getState().openWhatsNew()}
          className="mx-auto mt-6 block text-xs text-muted-foreground"
        >
          {version ? `Termly ${version}` : "Termly"} · What&apos;s new
        </button>
      </div>

      {hosts.length > 0 && (
        <Button
          className="absolute right-5 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] size-14 rounded-2xl shadow-lg [&_svg]:size-6"
          aria-label="Add a server"
          onClick={() => useHosts.getState().openEditor(null)}
        >
          <Plus />
        </Button>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-4">
      {title && (
        <h2 className="mb-1.5 px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {title}
        </h2>
      )}
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {children}
      </ul>
    </div>
  );
}

function Row({
  icon,
  title,
  subtitle,
  onOpen,
  action,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onOpen: () => void;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-center gap-1 pr-1.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3.5 text-left active:bg-accent"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">
          {icon}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium">
            {title}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {subtitle}
          </span>
        </span>
      </button>
      {action}
    </li>
  );
}

// ---- Key bar ----------------------------------------------------------------

/** Sends keys the phone keyboard lacks to the focused pane (or all, when broadcasting). */
function send(data: string) {
  const tab = activeTerminal();
  if (!tab) return;
  const panes = tab.broadcast ? tab.panes.map((p) => p.id) : [tab.focused];
  sendToPanes(panes, data);
}

const KEYS: { label: ReactNode; name: string; data: string }[] = [
  { label: "Esc", name: "Escape", data: "\x1b" },
  { label: "Tab", name: "Tab", data: "\t" },
  { label: <ArrowLeft />, name: "Left", data: "\x1b[D" },
  { label: <ArrowUp />, name: "Up", data: "\x1b[A" },
  { label: <ArrowDown />, name: "Down", data: "\x1b[B" },
  { label: <ArrowRight />, name: "Right", data: "\x1b[C" },
  { label: "|", name: "Pipe", data: "|" },
  { label: "/", name: "Slash", data: "/" },
  { label: "-", name: "Dash", data: "-" },
  { label: "~", name: "Tilde", data: "~" },
  { label: "Home", name: "Home", data: "\x1b[H" },
  { label: "End", name: "End", data: "\x1b[F" },
  { label: "PgUp", name: "Page up", data: "\x1b[5~" },
  { label: "PgDn", name: "Page down", data: "\x1b[6~" },
];

function KeyBar() {
  const ctrl = useKeyBar((s) => s.ctrl);
  const alt = useKeyBar((s) => s.alt);
  // Buttons must not take focus, or the phone keyboard closes.
  const keep = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();
  const key =
    "flex h-9 min-w-10 shrink-0 items-center justify-center rounded-md border bg-card px-2 text-[13px] font-medium active:bg-accent [&_svg]:size-4";

  return (
    <div className="flex shrink-0 gap-1.5 overflow-x-auto border-t bg-sidebar px-2 py-1.5 [scrollbar-width:none]">
      {(["ctrl", "alt"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onPointerDown={keep}
          onMouseDown={keep}
          onClick={() => useKeyBar.getState().toggle(m)}
          aria-pressed={m === "ctrl" ? ctrl : alt}
          className={cn(
            key,
            (m === "ctrl" ? ctrl : alt) &&
              "border-primary bg-primary text-primary-foreground",
          )}
        >
          {m === "ctrl" ? "Ctrl" : "Alt"}
        </button>
      ))}
      {KEYS.map((k) => (
        <button
          key={k.name}
          type="button"
          aria-label={k.name}
          onPointerDown={keep}
          onMouseDown={keep}
          onClick={() => {
            useKeyBar.setState({ ctrl: false, alt: false });
            send(alt ? `\x1b${k.data}` : k.data);
          }}
          className={key}
        >
          {k.label}
        </button>
      ))}
      <button
        type="button"
        aria-label="Paste"
        onPointerDown={keep}
        onMouseDown={keep}
        onClick={() =>
          void navigator.clipboard
            .readText()
            .then((text) => text && send(text))
            .catch(() => toast.error("Could not read the clipboard"))
        }
        className={key}
      >
        <ClipboardPaste />
      </button>
    </div>
  );
}
