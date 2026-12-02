import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Loader2, Pencil, RotateCw, X } from "lucide-react";
import { TestResult } from "@/components/test-result";
import { Button } from "@/components/ui/button";
import { useHosts } from "@/lib/hosts";
import {
  closeSession,
  openSession,
  resizeSession,
  writeSession,
  type OpenFailure,
} from "@/lib/sessions";
import { useTabs } from "@/lib/tabs";
import type { Theme } from "@/lib/theme";

type Phase =
  | { state: "connecting" }
  | { state: "open" }
  | { state: "closed"; exitStatus: number | null }
  | { state: "failed"; failure: OpenFailure };

const THEMES: Record<Theme, ITheme> = {
  dark: {
    background: "#15161a",
    foreground: "#e4e6ea",
    cursor: "#7aa7ff",
    cursorAccent: "#15161a",
    selectionBackground: "#7aa7ff55",
  },
  light: {
    background: "#fcfcfd",
    foreground: "#25272c",
    cursor: "#2f62d9",
    cursorAccent: "#fcfcfd",
    selectionBackground: "#2f62d933",
    yellow: "#a36d00",
    brightYellow: "#b07c00",
    white: "#6b6f76",
    brightWhite: "#3a3d42",
  },
};

export function TerminalView({
  tabId,
  hostId,
  title,
  active,
  theme,
}: {
  tabId: string;
  hostId: string;
  title: string;
  active: boolean;
  theme: Theme;
}) {
  const box = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const sessionRef = useRef<string | null>(null);
  const acceptRef = useRef<string | undefined>(undefined);
  const themeRef = useRef(theme);
  const [phase, setPhase] = useState<Phase>({ state: "connecting" });
  const [attempt, setAttempt] = useState(0);

  // The xterm instance lives as long as the tab.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const term = new Terminal({
      fontFamily:
        '"JetBrains Mono Variable", ui-monospace, "Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 10000,
      theme: THEMES[themeRef.current],
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch {
      // Falls back to the DOM renderer.
    }
    fit.fit();
    termRef.current = term;
    fitRef.current = fit;

    const input = term.onData((data) => {
      const id = sessionRef.current;
      if (id) void writeSession(id, data).catch(() => {});
    });
    const resized = term.onResize(({ cols, rows }) => {
      const id = sessionRef.current;
      if (id) void resizeSession(id, cols, rows).catch(() => {});
    });
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(el);
    // The font may load after the first measure.
    void document.fonts.ready.then(() => fit.fit());

    return () => {
      observer.disconnect();
      input.dispose();
      resized.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, []);

  useEffect(() => {
    themeRef.current = theme;
    if (termRef.current) termRef.current.options.theme = THEMES[theme];
  }, [theme]);

  useEffect(() => {
    if (!active) return;
    fitRef.current?.fit();
    termRef.current?.focus();
  }, [active]);

  // One SSH session per attempt; reconnect bumps `attempt`.
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    let disposed = false;
    let ended = false;
    let opened: string | null = null;
    const acceptFingerprint = acceptRef.current;
    acceptRef.current = undefined;

    openSession({
      hostId,
      cols: term.cols,
      rows: term.rows,
      acceptFingerprint,
      onData: (bytes) => term.write(bytes),
      onStatus: (s) => {
        ended = true;
        sessionRef.current = null;
        if (!disposed) setPhase({ state: "closed", exitStatus: s.exitStatus });
      },
    })
      .then((o) => {
        if (disposed) {
          void closeSession(o.sessionId);
          return;
        }
        opened = o.sessionId;
        if (ended) return;
        sessionRef.current = o.sessionId;
        setPhase({ state: "open" });
        term.focus();
        // The pane may have been resized while connecting.
        void resizeSession(o.sessionId, term.cols, term.rows).catch(() => {});
      })
      .catch((failure: OpenFailure) => {
        if (!disposed) setPhase({ state: "failed", failure });
      });

    return () => {
      disposed = true;
      sessionRef.current = null;
      if (opened) void closeSession(opened);
    };
  }, [attempt, hostId]);

  const reconnect = (acceptFingerprint?: string) => {
    acceptRef.current = acceptFingerprint;
    termRef.current?.write("\r\n");
    setPhase({ state: "connecting" });
    setAttempt((a) => a + 1);
  };

  const editHost = () => {
    const host = useHosts.getState().hosts.find((h) => h.id === hostId);
    if (host) useHosts.getState().openEditor(host);
  };

  return (
    <div
      className="relative h-full bg-[#fcfcfd] dark:bg-[#15161a]"
      data-tab={tabId}
    >
      <div ref={box} className="absolute inset-0 px-2 pt-1.5 pb-1" />

      {phase.state === "connecting" && (
        <div className="pointer-events-none absolute top-3 right-4 flex items-center gap-2 rounded-md border bg-popover/90 px-2.5 py-1 text-xs text-muted-foreground shadow-sm">
          <Loader2 className="size-3.5 animate-spin" /> Connecting to {title}…
        </div>
      )}

      {phase.state === "failed" && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/70 p-6 backdrop-blur-[1px]">
          <div className="w-full max-w-md space-y-3 rounded-xl border bg-popover p-4 shadow-xl">
            <p className="text-sm font-semibold">Could not open {title}</p>
            <TestResult
              test={{ state: "done", outcome: phase.failure }}
              onTrust={(fp) => reconnect(fp)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={editHost}>
                <Pencil /> Edit host
              </Button>
              {phase.failure.status !== "unknown-host-key" && (
                <Button size="sm" onClick={() => reconnect()}>
                  <RotateCw /> Retry
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {phase.state === "closed" && (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 border-t bg-popover/95 px-4 py-2 text-[13px]">
          <span className="text-muted-foreground">
            Session ended
            {phase.exitStatus !== null && ` (exit ${phase.exitStatus})`}
          </span>
          <span className="ml-auto flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => useTabs.getState().close(tabId)}
            >
              <X /> Close tab
            </Button>
            <Button size="sm" onClick={() => reconnect()} autoFocus>
              <RotateCw /> Reconnect
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
