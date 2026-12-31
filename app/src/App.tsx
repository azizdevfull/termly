import { useEffect, type CSSProperties } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { Toaster, toast } from "sonner";
import { ActivityPanel } from "@/components/activity-panel";
import { ApprovalDialog } from "@/components/approval-dialog";
import { AskDialog } from "@/components/ask-dialog";
import { BackupsDialog } from "@/components/backups-dialog";
import { CommandPalette } from "@/components/command-palette";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ConnectAgentDialog } from "@/components/connect-agent-dialog";
import { HostDialog } from "@/components/host-dialog";
import { HostsPanel } from "@/components/hosts-panel";
import { PortsDialog } from "@/components/ports-dialog";
import { ReplayDialog } from "@/components/replay-dialog";
import { SettingsDialog } from "@/components/settings-dialog";
import { ShortcutsDialog } from "@/components/shortcuts-dialog";
import { SnippetsDialog } from "@/components/snippets-dialog";
import { SupportDialog } from "@/components/support-dialog";
import { StatusBar } from "@/components/status-bar";
import { TabBar } from "@/components/tab-bar";
import { TitleBar } from "@/components/title-bar";
import { TooltipProvider } from "@/components/ui/misc";
import { useEditorView, watchQuit } from "@/lib/editor";
import { useTheme } from "@/lib/theme";
import { useHosts } from "@/lib/hosts";
import { useMcp } from "@/lib/mcp";
import { initSharedTerminals } from "@/lib/shared-terminals";
import { handleShortcut } from "@/lib/shortcuts";
import { startAutoUpdates } from "@/lib/updater";
import { useAppVersion } from "@/lib/version";
import { useTunnels } from "@/lib/tunnels";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { FilesView } from "@/views/files-view";
import { HealthView } from "@/views/health-view";
import { TabView } from "@/views/tab-view";
import { Welcome } from "@/views/welcome";
import { WhatsNew } from "@/views/whats-new";
import { syncLang, tr, trError, useLang } from "@/lib/i18n";

/** The toasts' own color variables, from the color scheme in use. */
const TOAST_COLORS = Object.fromEntries(
  [
    ["normal", "foreground"],
    ["info", "primary"],
    ["success", "success"],
    ["warning", "warning"],
    ["error", "destructive"],
  ].flatMap(([kind, color]) => [
    [`--${kind}-bg`, `color-mix(in srgb, var(--${color}) 8%, var(--popover))`],
    [
      `--${kind}-border`,
      `color-mix(in srgb, var(--${color}) 30%, var(--popover))`,
    ],
    [`--${kind}-text`, `var(--${color})`],
  ]),
) as CSSProperties;

export function App() {
  // Re-renders everything when the language changes.
  useLang();
  const { theme, toggle } = useTheme();
  const version = useAppVersion();
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
  const EditorView = useEditorView((s) => s.View);
  const activityOpen = useMcp((s) => s.panelOpen);

  useEffect(() => {
    // Capture phase, so the terminal never sees keys the app handles.
    const onKey = (e: KeyboardEvent) => {
      if (handleShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => useMcp.getState().init(), []);

  useEffect(() => initSharedTerminals(), []);

  useEffect(() => useTunnels.getState().init(), []);

  useEffect(() => {
    useHosts
      .getState()
      .load()
      .catch((e: unknown) =>
        toast.error(tr("Could not load hosts"), { description: trError(e) }),
      );
  }, []);

  useEffect(() => {
    void syncLang().catch((e: unknown) =>
      console.warn("language not applied", e),
    );
  }, []);

  useEffect(() => watchQuit(), []);

  useEffect(() => startAutoUpdates(), []);

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <TitleBar theme={theme} onToggleTheme={toggle} />
        <PanelGroup
          direction="horizontal"
          autoSaveId="termly-layout"
          className="min-h-0 flex-1"
        >
          <Panel
            id="hosts"
            order={1}
            defaultSize={20}
            minSize={13}
            maxSize={40}
          >
            <HostsPanel />
          </Panel>
          <PanelResizeHandle className="w-px bg-border transition-colors data-[resize-handle-state=drag]:bg-primary data-[resize-handle-state=hover]:bg-primary" />
          <Panel id="main" order={2} minSize={40}>
            <div className="flex h-full min-w-0 flex-col">
              <TabBar />
              <div className="relative min-h-0 flex-1">
                {tabs.map((t) => (
                  <div
                    key={t.id}
                    className={cn(
                      "absolute inset-0",
                      t.id !== active && "invisible",
                    )}
                  >
                    {t.kind === "welcome" ? (
                      <Welcome />
                    ) : t.kind === "whats-new" ? (
                      <WhatsNew version={version} />
                    ) : t.kind === "health" ? (
                      <HealthView visible={t.id === active} />
                    ) : t.kind === "files" ? (
                      <FilesView tab={t} />
                    ) : t.kind === "editor" ? (
                      EditorView && (
                        <EditorView tab={t} visible={t.id === active} />
                      )
                    ) : (
                      <TabView tab={t} visible={t.id === active} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </Panel>
          {activityOpen && (
            <>
              <PanelResizeHandle className="w-px bg-border transition-colors data-[resize-handle-state=drag]:bg-primary data-[resize-handle-state=hover]:bg-primary" />
              <Panel
                id="activity"
                order={3}
                defaultSize={26}
                minSize={18}
                maxSize={45}
              >
                <ActivityPanel />
              </Panel>
            </>
          )}
        </PanelGroup>
        <StatusBar version={version} />
      </div>
      <HostDialog />
      <ConnectAgentDialog />
      <ApprovalDialog />
      <CommandPalette onToggleTheme={toggle} />
      <ConfirmDialog />
      <AskDialog />
      <SettingsDialog />
      <ShortcutsDialog />
      <BackupsDialog />
      <ReplayDialog />
      <SnippetsDialog />
      <PortsDialog />
      <SupportDialog />
      <Toaster
        theme={theme}
        position="bottom-right"
        richColors
        closeButton
        toastOptions={{ className: "font-sans" }}
        style={TOAST_COLORS}
      />
    </TooltipProvider>
  );
}
