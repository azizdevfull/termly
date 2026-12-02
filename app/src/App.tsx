import { useEffect } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { Toaster, toast } from "sonner";
import { ActivityPanel } from "@/components/activity-panel";
import { ApprovalDialog } from "@/components/approval-dialog";
import { AskDialog } from "@/components/ask-dialog";
import { CommandPalette } from "@/components/command-palette";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ConnectAgentDialog } from "@/components/connect-agent-dialog";
import { HostDialog } from "@/components/host-dialog";
import { HostsPanel } from "@/components/hosts-panel";
import { SettingsDialog } from "@/components/settings-dialog";
import { SnippetsDialog } from "@/components/snippets-dialog";
import { StatusBar } from "@/components/status-bar";
import { TabBar } from "@/components/tab-bar";
import { TitleBar } from "@/components/title-bar";
import { TooltipProvider } from "@/components/ui/misc";
import { useTheme } from "@/lib/theme";
import { useHosts } from "@/lib/hosts";
import { useMcp } from "@/lib/mcp";
import { handleShortcut } from "@/lib/shortcuts";
import { startAutoUpdates } from "@/lib/updater";
import { useAppVersion } from "@/lib/version";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { TabView } from "@/views/tab-view";
import { Welcome } from "@/views/welcome";
import { WhatsNew } from "@/views/whats-new";
import { MobileApp } from "@/views/mobile";
import { isMobile } from "@/lib/platform";

export function App() {
  return isMobile ? <PhoneApp /> : <DesktopApp />;
}

function PhoneApp() {
  const { theme, toggle } = useTheme();
  const version = useAppVersion();
  return <MobileApp theme={theme} onToggleTheme={toggle} version={version} />;
}

function DesktopApp() {
  const { theme, toggle } = useTheme();
  const version = useAppVersion();
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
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

  useEffect(() => {
    useHosts
      .getState()
      .load()
      .catch((e: unknown) =>
        toast.error("Could not load hosts", { description: String(e) }),
      );
  }, []);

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
                    ) : (
                      <TabView
                        tab={t}
                        visible={t.id === active}
                        theme={theme}
                      />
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
      <SettingsDialog theme={theme} />
      <SnippetsDialog />
      <Toaster
        theme={theme}
        position="bottom-right"
        richColors
        closeButton
        toastOptions={{ className: "font-sans" }}
      />
    </TooltipProvider>
  );
}
