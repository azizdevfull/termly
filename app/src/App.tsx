import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { HostsPanel } from "@/components/hosts-panel";
import { StatusBar } from "@/components/status-bar";
import { TabBar } from "@/components/tab-bar";
import { TitleBar } from "@/components/title-bar";
import { TooltipProvider } from "@/components/ui/misc";
import { useTheme } from "@/lib/theme";
import { Welcome } from "@/views/welcome";

interface AppInfo {
  version: string;
  mcp_server_name: string;
}

export function App() {
  const { theme, toggle } = useTheme();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [backendOnline, setBackendOnline] = useState(true);

  useEffect(() => {
    invoke<AppInfo>("app_info")
      .then(setInfo)
      .catch(() => setBackendOnline(false));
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
              <div className="min-h-0 flex-1">
                <Welcome />
              </div>
            </div>
          </Panel>
        </PanelGroup>
        <StatusBar
          version={info?.version ?? null}
          backendOnline={backendOnline}
        />
      </div>
    </TooltipProvider>
  );
}
