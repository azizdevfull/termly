import { useEffect } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { Toaster, toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { HostDialog } from "@/components/host-dialog";
import { HostsPanel } from "@/components/hosts-panel";
import { StatusBar } from "@/components/status-bar";
import { TabBar } from "@/components/tab-bar";
import { TitleBar } from "@/components/title-bar";
import { TooltipProvider } from "@/components/ui/misc";
import { useTheme } from "@/lib/theme";
import { useHosts } from "@/lib/hosts";
import { checkForUpdates } from "@/lib/updater";
import { useAppVersion } from "@/lib/version";
import { useTabs } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { TerminalView } from "@/views/terminal";
import { Welcome } from "@/views/welcome";

export function App() {
  const { theme, toggle } = useTheme();
  const version = useAppVersion();
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);

  useEffect(() => {
    // Ctrl+W belongs to the shell (delete word), so tabs close with Ctrl+Shift+W.
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        const t = useTabs.getState();
        t.close(t.active);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    useHosts
      .getState()
      .load()
      .catch((e: unknown) =>
        toast.error("Could not load hosts", { description: String(e) }),
      );
  }, []);

  useEffect(() => {
    // Let the window settle before the first network call.
    const t = window.setTimeout(() => void checkForUpdates(false), 4000);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <TitleBar theme={theme} onToggleTheme={toggle} />
        <PanelGroup
          direction="horizontal"
          autoSaveId="termly-layout"
          className="min-h-0 flex-1"
        >
          <Panel defaultSize={20} minSize={13} maxSize={40}>
            <HostsPanel />
          </Panel>
          <PanelResizeHandle className="w-px bg-border transition-colors data-[resize-handle-state=drag]:bg-primary data-[resize-handle-state=hover]:bg-primary" />
          <Panel minSize={40}>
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
                    ) : (
                      <TerminalView
                        tabId={t.id}
                        hostId={t.hostId}
                        title={t.title}
                        active={t.id === active}
                        theme={theme}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        </PanelGroup>
        <StatusBar version={version} />
      </div>
      <HostDialog />
      <ConfirmDialog />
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
