import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Loader2, Pencil, RotateCw, WifiOff, X } from "lucide-react";
import { SEARCH_LIMIT, TerminalSearch } from "@/components/terminal-search";
import {
  ShareButton,
  SuggestionBar,
  terminalText,
} from "@/components/terminal-share";
import { TestResult } from "@/components/test-result";
import { Button } from "@/components/ui/button";
import { useHosts } from "@/lib/hosts";
import {
  bindPane,
  closeSession,
  openSession,
  resizeSession,
  sendToPanes,
  writeSession,
  type OpenFailure,
} from "@/lib/sessions";
import {
  answerSuggestion,
  registerPane,
  shareTerminal,
  useSharedTerminals,
} from "@/lib/shared-terminals";
import { readClipboard } from "@/lib/clipboard";
import { actionFor, comboOf } from "@/lib/shortcuts";
import { useTabs } from "@/lib/tabs";
import { useTerminalSettings } from "@/lib/terminal-settings";
import { useScheme } from "@/lib/theme";
import { tr } from "@/lib/i18n";

type Phase =
  | { state: "connecting" }
  | { state: "open" }
  | { state: "closed"; exitStatus: number | null }
  | { state: "failed"; failure: OpenFailure }
  /** Connection dropped; the next try starts at `at`. */
  | { state: "waiting"; attempt: number; at: number };

/** Pause before each automatic retry, in seconds; the last one repeats. */
const RETRY_DELAYS = [1, 2, 4, 8, 15, 30];
const MAX_RETRIES = 40;

const DIM = (text: string) => `\r\n\x1b[2m${text}\x1b[0m\r\n`;

export function TerminalView({
  tabId,
  paneId,
  hostId,
  title,
  visible,
  focused,
}: {
  tabId: string;
  paneId: string;
  hostId: string;
  title: string;
  /** Its tab is the active one. */
  visible: boolean;
  /** It is the tab's focused pane. */
  focused: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const sessionRef = useRef<string | null>(null);
  /** The open search bar; `request` grows when it is asked for again. */
  const [search, setSearch] = useState<{
    addon: SearchAddon;
    request: number;
    initial: string;
  } | null>(null);
  /** Key the user approved for the next attempt, and whether it replaces one. */
  const acceptRef = useRef<{ fingerprint: string; replace: boolean }>(
    undefined,
  );
  /** Consecutive automatic retries since the connection dropped. */
  const retryRef = useRef(0);
  const settings = useTerminalSettings();
  const colors = useScheme().colors;
  const initial = useRef({ colors, settings });
  const [phase, setPhase] = useState<Phase>({ state: "connecting" });
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const focusRef = useRef(false);
  const shared = useSharedTerminals((s) => s.panes.includes(paneId));
  const suggestion = useSharedTerminals((s) => s.suggestions[paneId]);
  /** The suggestion the user typed past; Tab and Esc go to the server again. */
  const [passed, setPassed] = useState<string | null>(null);
  /** A full-screen program such as vim or less is running. */
  const [fullScreen, setFullScreen] = useState(false);
  const [view, setView] = useState<{
    term: Terminal;
    box: HTMLElement;
  } | null>(null);
  /** Answers a suggestion from the keyboard; false when the key is not for it. */
  const suggestKey = useRef<(e: KeyboardEvent) => boolean>(() => false);
  useEffect(() => {
    focusRef.current = visible && focused;
  });

  // The xterm instance lives as long as the pane.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const { colors, settings } = initial.current;
    const term = new Terminal({
      fontFamily:
        '"JetBrains Mono Variable", ui-monospace, "Cascadia Mono", Consolas, monospace',
      fontSize: settings.fontSize,
      fontWeight: 400,
      fontWeightBold: 650,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: settings.cursorStyle,
      cursorInactiveStyle: "outline",
      drawBoldTextInBrightColors: false,
      minimumContrastRatio: 3,
      scrollback: 10000,
      // Search marks its matches with decorations.
      allowProposedApi: true,
      theme: colors,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const finder = new SearchAddon({ highlightLimit: SEARCH_LIMIT });
    term.loadAddon(finder);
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
    setView({ term, box: el });
    const unregister = registerPane(paneId, () => terminalText(term));
    const screens = term.buffer.onBufferChange((b) =>
      setFullScreen(b.type === "alternate"),
    );

    // Copy without Shift (Ctrl+C) copies when text is selected, otherwise the
    // key goes to the server and interrupts as usual.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if (suggestKey.current(e)) {
        e.preventDefault();
        return false;
      }
      const combo = comboOf(e);
      const action = combo && actionFor(combo);
      if (action === "copy") {
        const text = term.getSelection();
        if (!text && !e.shiftKey) return true;
        if (text) void navigator.clipboard.writeText(text).catch(() => {});
        if (!e.shiftKey) term.clearSelection();
      } else if (action === "paste") {
        void readClipboard().then((text) => {
          if (text && termRef.current === term) term.paste(text);
        });
      } else if (action === "find") {
        const selected = term.getSelection();
        setSearch((s) => ({
          addon: finder,
          request: (s?.request ?? 0) + 1,
          initial:
            selected && !selected.includes("\n")
              ? selected
              : (s?.initial ?? ""),
        }));
      } else {
        return true;
      }
      // Or the browser would paste a second time.
      e.preventDefault();
      return false;
    });

    const input = term.onData((data) => {
      const tab = useTabs.getState().tabs.find((t) => t.id === tabId);
      if (tab?.kind === "terminal" && tab.broadcast) {
        sendToPanes(
          tab.panes.map((p) => p.id),
          data,
        );
        return;
      }
      const id = sessionRef.current;
      if (id) writeSession(id, data);
    });
    const resized = term.onResize(({ cols, rows }) => {
      const id = sessionRef.current;
      if (id) void resizeSession(id, cols, rows).catch(() => {});
    });
    const onFocus = () => useTabs.getState().focusPane(tabId, paneId);
    term.textarea?.addEventListener("focus", onFocus);
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(el);
    // The font may load after the first measure.
    void document.fonts.ready.then(() => fit.fit());

    return () => {
      observer.disconnect();
      term.textarea?.removeEventListener("focus", onFocus);
      input.dispose();
      resized.dispose();
      screens.dispose();
      unregister();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [tabId, paneId]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = colors;
    term.options.cursorStyle = settings.cursorStyle;
    if (term.options.fontSize !== settings.fontSize) {
      term.options.fontSize = settings.fontSize;
      fitRef.current?.fit();
    }
  }, [colors, settings.cursorStyle, settings.fontSize]);

  useEffect(() => {
    if (!visible) return;
    fitRef.current?.fit();
    if (focused) termRef.current?.focus();
  }, [visible, focused]);

  // One SSH session per attempt; reconnecting bumps `attempt`.
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    let disposed = false;
    let ended = false;
    let opened: string | null = null;
    const approval = acceptRef.current;
    acceptRef.current = undefined;

    const retryLater = () => {
      const n = ++retryRef.current;
      if (n > MAX_RETRIES) {
        retryRef.current = 0;
        setPhase({ state: "closed", exitStatus: null });
        return;
      }
      const delay = RETRY_DELAYS[Math.min(n - 1, RETRY_DELAYS.length - 1)];
      setPhase({ state: "waiting", attempt: n, at: Date.now() + delay * 1000 });
    };

    openSession({
      hostId,
      cols: term.cols,
      rows: term.rows,
      acceptFingerprint: approval?.fingerprint,
      replaceKey: approval?.replace,
      onData: (bytes) => term.write(bytes),
      onStatus: (s) => {
        ended = true;
        sessionRef.current = null;
        bindPane(paneId, null);
        if (disposed) return;
        // No exit status: the link died rather than the shell exiting.
        if (
          s.exitStatus === null &&
          useTerminalSettings.getState().autoReconnect
        ) {
          term.write(DIM(tr("[connection lost]")));
          retryLater();
        } else {
          setPhase({ state: "closed", exitStatus: s.exitStatus });
        }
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
        bindPane(paneId, o.sessionId);
        if (retryRef.current > 0) term.write(DIM("[reconnected]"));
        retryRef.current = 0;
        setPhase({ state: "open" });
        if (focusRef.current) term.focus();
        // The pane may have been resized while connecting.
        void resizeSession(o.sessionId, term.cols, term.rows).catch(() => {});
      })
      .catch((failure: OpenFailure) => {
        if (disposed) return;
        // While retrying, only network errors are worth another try.
        if (retryRef.current > 0 && failure.status === "error") retryLater();
        else {
          retryRef.current = 0;
          setPhase({ state: "failed", failure });
        }
      });

    return () => {
      disposed = true;
      sessionRef.current = null;
      bindPane(paneId, null);
      if (opened) void closeSession(opened);
    };
  }, [attempt, hostId, paneId]);

  // Countdown to the next automatic retry; going online retries at once.
  const waiting = phase.state === "waiting" ? phase : null;
  useEffect(() => {
    if (!waiting) return;
    const retry = () => {
      setPhase({ state: "connecting" });
      setAttempt((a) => a + 1);
    };
    const timer = setTimeout(retry, Math.max(0, waiting.at - Date.now()));
    const tick = setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener("online", retry);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
      window.removeEventListener("online", retry);
    };
  }, [waiting]);

  const reconnect = (fingerprint?: string, replace = false) => {
    acceptRef.current = fingerprint ? { fingerprint, replace } : undefined;
    retryRef.current = 0;
    termRef.current?.write("\r\n");
    setPhase({ state: "connecting" });
    setAttempt((a) => a + 1);
  };

  const stopRetrying = () => {
    retryRef.current = 0;
    setPhase({ state: "closed", exitStatus: null });
  };

  const editHost = () => {
    const host = useHosts.getState().hosts.find((h) => h.id === hostId);
    if (host) useHosts.getState().openEditor(host);
  };

  // Remembers the text, so asking again finds it still there.
  const keepSearch = (initial: string) =>
    setSearch((s) => s && { ...s, initial });

  const closeSearch = () => {
    setSearch(null);
    termRef.current?.focus();
  };

  const canInsert = phase.state === "open" && !fullScreen;
  const keysActive = !!suggestion && passed !== suggestion.id;

  const insertSuggestion = () => {
    const id = sessionRef.current;
    if (!suggestion || !canInsert || !id) return;
    // Only this pane, even while broadcasting, and without Enter.
    writeSession(id, suggestion.command);
    answerSuggestion(suggestion, true);
    termRef.current?.focus();
  };

  const dismissSuggestion = () => {
    if (suggestion) answerSuggestion(suggestion, false);
    termRef.current?.focus();
  };

  useEffect(() => {
    suggestKey.current = (e) => {
      if (!suggestion || !keysActive || !canInsert) return false;
      const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
      if (plain && e.key === "Tab") insertSuggestion();
      else if (plain && e.key === "Escape") dismissSuggestion();
      else {
        // The line is no longer empty, or a program is being answered.
        if (!["Shift", "Control", "Alt", "Meta"].includes(e.key))
          setPassed(suggestion.id);
        return false;
      }
      return true;
    };
  });

  const closePane = () => useTabs.getState().closePane(tabId, paneId);

  return (
    <div
      className="group/term relative h-full"
      style={{ background: colors.background }}
      data-pane={paneId}
    >
      <div ref={box} className="absolute inset-0 py-2 pr-1 pl-3" />

      {search && (
        <TerminalSearch
          key={search.request}
          {...search}
          onQuery={keepSearch}
          onClose={closeSearch}
        />
      )}

      {view && suggestion && (
        <SuggestionBar
          key={suggestion.id}
          {...view}
          suggestion={suggestion}
          keysActive={keysActive}
          canInsert={canInsert}
          color={colors.foreground ?? "inherit"}
          below={!!search}
          onInsert={insertSuggestion}
          onDismiss={dismissSuggestion}
        />
      )}

      {(shared || phase.state === "open") && (
        <ShareButton
          shared={shared}
          onChange={(on) => void shareTerminal(paneId, hostId, on)}
        />
      )}

      {phase.state === "connecting" && (
        <div className="pointer-events-none absolute top-3 right-4 flex items-center gap-2 rounded-md border bg-popover/90 px-2.5 py-1 text-xs text-muted-foreground shadow-sm">
          <Loader2 className="size-3.5 animate-spin" />{" "}
          {tr("Connecting to {name}…", { name: title })}
        </div>
      )}

      {phase.state === "waiting" && (
        <div className="absolute inset-x-0 top-0 flex items-center gap-3 border-b bg-popover/95 px-4 py-2 text-[13px]">
          <WifiOff className="size-4 shrink-0 text-warning" />
          <span className="min-w-0 truncate">
            {tr("Connection to {name} lost. Reconnecting in {s}s", {
              name: title,
              s: Math.max(0, Math.ceil((phase.at - now) / 1000)),
            })}
            <span className="text-muted-foreground">
              {" "}
              · {tr("attempt {n}", { n: phase.attempt })}
            </span>
          </span>
          <span className="ml-auto flex shrink-0 gap-2">
            <Button variant="ghost" size="sm" onClick={stopRetrying}>
              {tr("Stop")}
            </Button>
            <Button size="sm" onClick={() => reconnect()}>
              <RotateCw /> {tr("Now")}
            </Button>
          </span>
        </div>
      )}

      {phase.state === "failed" && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/70 p-6 backdrop-blur-[1px]">
          <div className="w-full max-w-md space-y-3 rounded-xl border bg-popover p-4 shadow-xl">
            <p className="text-sm font-semibold">
              {tr("Could not open {name}", { name: title })}
            </p>
            <TestResult
              test={{ state: "done", outcome: phase.failure }}
              onTrust={(fp, replace) => reconnect(fp, replace)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={editHost}>
                <Pencil /> {tr("Edit host")}
              </Button>
              {/* Retrying gives the same answer until the key is trusted. */}
              {phase.failure.status !== "unknown-host-key" &&
                phase.failure.status !== "host-key-changed" && (
                  <Button size="sm" onClick={() => reconnect()}>
                    <RotateCw /> {tr("Retry")}
                  </Button>
                )}
            </div>
          </div>
        </div>
      )}

      {phase.state === "closed" && (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 border-t bg-popover/95 px-4 py-2 text-[13px]">
          <span className="text-muted-foreground">
            {phase.exitStatus === null
              ? tr("Session ended")
              : tr("Session ended (exit {code})", { code: phase.exitStatus })}
          </span>
          <span className="ml-auto flex gap-2">
            <Button variant="ghost" size="sm" onClick={closePane}>
              <X /> {tr("Close")}
            </Button>
            <Button size="sm" onClick={() => reconnect()} autoFocus>
              <RotateCw /> {tr("Reconnect")}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
