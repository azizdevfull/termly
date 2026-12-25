import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Text } from "@codemirror/state";
import {
  drawSelection,
  EditorView as CodeMirror,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import {
  Laptop,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Server,
  WrapText,
} from "lucide-react";
import { toast } from "sonner";
import { DiffView } from "@/components/approval-dialog";
import { confirmDestructive } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/misc";
import {
  isDenied,
  readText,
  setDirty,
  useDirty,
  withSftp,
  writeText,
  type SaveOutcome,
} from "@/lib/editor";
import { languageOf } from "@/lib/editor-languages";
import { closeSftp, holdSftp } from "@/lib/files";
import type { EditorTab } from "@/lib/tabs";
import { useHosts } from "@/lib/hosts";
import { useTerminalSettings } from "@/lib/terminal-settings";
import { tr, trError } from "@/lib/i18n";

/** Comparing larger texts line by line could freeze the window. */
const MAX_DIFF = 300_000;

// Colors are the app's own variables, so switching the theme needs no work here.
const highlight = HighlightStyle.define([
  {
    tag: [t.keyword, t.modifier, t.operatorKeyword, t.bool, t.null, t.atom],
    color: "var(--syntax-keyword)",
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.attributeValue],
    color: "var(--syntax-string)",
  },
  { tag: [t.number, t.unit, t.color], color: "var(--syntax-number)" },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.definition(t.propertyName),
      t.propertyName,
      t.typeName,
      t.className,
      t.tagName,
      t.attributeName,
      t.heading,
    ],
    color: "var(--syntax-function)",
  },
  { tag: [t.comment, t.meta], color: "var(--syntax-comment)" },
  { tag: t.heading, fontWeight: "600" },
  { tag: t.link, textDecoration: "underline" },
]);

const look = CodeMirror.theme({
  "&": { height: "100%", color: "var(--foreground)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.55" },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    border: "none",
  },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklab, var(--accent) 45%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
    {
      backgroundColor: "color-mix(in oklab, var(--primary) 32%, transparent)",
    },
  ".cm-searchMatch, .cm-selectionMatch": {
    backgroundColor: "color-mix(in oklab, var(--warning) 28%, transparent)",
  },
  ".cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklab, var(--warning) 60%, transparent)",
  },
  ".cm-panels": {
    backgroundColor: "var(--sidebar)",
    color: "var(--foreground)",
  },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-textfield": {
    backgroundColor: "var(--background)",
    border: "1px solid var(--input)",
    borderRadius: "4px",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--secondary)",
    border: "1px solid var(--border)",
    borderRadius: "4px",
  },
});

const wrapping = new Compartment();
const language = new Compartment();

/**
 * Windows line ends are edited as plain ones and put back on save. Files that
 * mix both are left exactly as they are.
 */
function splitEol(raw: string): { text: string; crlf: boolean } {
  if (!raw.includes("\r\n")) return { text: raw, crlf: false };
  const bare = raw.replaceAll("\r\n", "");
  if (/[\r\n]/.test(bare)) return { text: raw, crlf: false };
  return { text: raw.replaceAll("\r\n", "\n"), crlf: true };
}

type Conflict = Extract<SaveOutcome, { status: "conflict" }> & { mine: string };

export function EditorView({
  tab,
  visible,
}: {
  tab: EditorTab;
  visible: boolean;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const cm = useRef<CodeMirror>(null);
  const sftp = useRef(tab.sftpId);
  /** What is on disk, as far as this tab knows. */
  const disk = useRef<{ doc: Text | null; version: string; crlf: boolean }>({
    doc: null,
    version: tab.file.version,
    crlf: false,
  });
  const running = useRef(false);
  /** The user agreed to save this file as root; holds until the tab closes. */
  const [asRoot, setAsRoot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [wrap, setWrap] = useState(false);
  const [languageName, setLanguageName] = useState<string | null>(null);
  const [position, setPosition] = useState("1:1");
  const [crlf, setCrlf] = useState(false);
  const dirty = useDirty((s) => s.ids.has(tab.id));
  const fontSize = useTerminalSettings((s) => s.fontSize);
  const local = tab.side === "local";
  const login = useHosts((s) => s.hosts.find((h) => h.id === tab.hostId)?.user);
  const names = { name: tab.name, where: tab.title };

  useEffect(() => {
    if (!parent.current) return;
    const { text, crlf } = splitEol(tab.file.text);
    const view = new CodeMirror({
      parent: parent.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          // Keeps a stray \r in the text instead of turning it into a new line.
          EditorState.lineSeparator.of("\n"),
          CodeMirror.clipboardInputFilter.of((s) => s.replace(/\r\n?/g, "\n")),
          indentUnit.of(/^\t/m.test(text) ? "\t" : "  "),
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          highlightSpecialChars(),
          highlightSelectionMatches(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(highlight),
          keymap.of([
            ...searchKeymap,
            ...historyKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          look,
          wrapping.of([]),
          language.of([]),
          CodeMirror.contentAttributes.of({ "aria-label": tab.name }),
          CodeMirror.updateListener.of((u) => {
            if (u.docChanged) {
              const saved = disk.current.doc;
              setDirty(tab.id, !saved || !u.state.doc.eq(saved));
            }
            if (u.docChanged || u.selectionSet) {
              const head = u.state.selection.main.head;
              const line = u.state.doc.lineAt(head);
              setPosition(`${line.number}:${head - line.from + 1}`);
            }
          }),
        ],
      }),
    });
    cm.current = view;
    disk.current = {
      doc: view.state.doc,
      version: tab.file.version,
      crlf,
    };
    setCrlf(crlf);

    let disposed = false;
    const lang = languageOf(tab.path, view.state.doc.line(1).text);
    if (lang)
      lang
        .load()
        .then((support) => {
          if (disposed) return;
          view.dispatch({ effects: language.reconfigure(support) });
          setLanguageName(lang.name);
        })
        // Without highlighting the file is still editable.
        .catch((e: unknown) => console.warn("no highlighting", e));
    return () => {
      disposed = true;
      view.destroy();
      cm.current = null;
      setDirty(tab.id, false);
    };
  }, [tab.id, tab.path, tab.name, tab.file]);

  // Keeps the connection open after the files tab it came from is closed.
  useEffect(() => {
    sftp.current = tab.sftpId;
    if (tab.sftpId) holdSftp(tab.sftpId);
    return () => {
      if (sftp.current) void closeSftp(sftp.current);
    };
  }, [tab.sftpId]);

  useEffect(() => {
    if (visible) cm.current?.focus();
  }, [visible]);

  useEffect(() => cm.current?.requestMeasure(), [fontSize]);

  const run = useCallback(
    async <T,>(fn: (sftpId: string | null) => Promise<T>): Promise<T> => {
      if (!tab.hostId || !sftp.current) return fn(null);
      const old = sftp.current;
      const { sftpId, value } = await withSftp(tab.hostId, old, fn);
      if (sftpId !== old) {
        void closeSftp(old);
        // The tab may have been closed while this was running.
        if (cm.current) sftp.current = sftpId;
        else void closeSftp(sftpId);
      }
      return value;
    },
    [tab.hostId],
  );

  /** Runs one save or reload at a time. */
  const exclusive = async (what: string, fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(what, {
        description: trError(e),
      });
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  /** Saves over version `base`; by default the one this tab opened or saved. */
  const save = (base: string | null = disk.current.version) =>
    exclusive(tr("Could not save {name}", { name: tab.name }), async () => {
      const view = cm.current;
      if (!view) return;
      const doc = view.state.doc;
      const plain = doc.toString();
      const mine = disk.current.crlf ? plain.replaceAll("\n", "\r\n") : plain;
      const write = (root: boolean) =>
        run((id) => writeText(tab.side, id, tab.path, mine, base, root));
      let result: SaveOutcome;
      try {
        result = await write(asRoot);
      } catch (e) {
        if (local || asRoot || login === "root" || !isDenied(e)) throw e;
        const agreed = await confirmDestructive({
          title: tr("Save {name} as root?", { name: tab.name }),
          description: tr(
            "Your login may not change this file. Termly can save it with sudo; its owner and permissions stay the same. Later saves in this tab use sudo too.",
          ),
          confirm: tr("Save as root"),
        });
        if (!agreed) return;
        result = await write(true);
        setAsRoot(true);
      }
      if (result.status === "conflict") {
        setConflict({ ...result, mine });
        return;
      }
      setConflict(null);
      disk.current = { ...disk.current, doc, version: result.version };
      // Typing may have gone on during the save.
      if (cm.current) setDirty(tab.id, !cm.current.state.doc.eq(doc));
    });

  const show = (file: { text: string; version: string }) => {
    const view = cm.current;
    if (!view) return;
    const { text, crlf } = splitEol(file.text);
    const head = Math.min(view.state.selection.main.head, text.length);
    // A normal edit, so undo brings back what was there before.
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: head },
      scrollIntoView: true,
    });
    disk.current = { doc: view.state.doc, version: file.version, crlf };
    setCrlf(crlf);
    setDirty(tab.id, false);
  };

  const reload = async () => {
    if (
      dirty &&
      !(await confirmDestructive({
        title: tr("Reload {name}?", { name: tab.name }),
        description: tr(
          "Your unsaved changes are replaced by the file on disk.",
        ),
        confirm: tr("Reload"),
      }))
    )
      return;
    await exclusive(
      tr("Could not reload {name}", { name: tab.name }),
      async () => show(await run((id) => readText(tab.side, id, tab.path))),
    );
  };

  const toggleWrap = () => {
    cm.current?.dispatch({
      effects: wrapping.reconfigure(wrap ? [] : CodeMirror.lineWrapping),
    });
    setWrap(!wrap);
  };

  const Icon = tab.side === "local" ? Laptop : Server;
  const theirs = conflict?.current ?? null;

  return (
    <div
      className="flex h-full flex-col bg-background"
      onKeyDown={(e) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          !e.shiftKey &&
          !e.altKey &&
          e.key.toLowerCase() === "s"
        ) {
          e.preventDefault();
          if (!conflict) void save();
        }
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-sidebar px-2.5">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-[12px] font-semibold">
          {tab.side === "local" ? tr("This computer") : tab.title}
        </span>
        <span
          className="truncate font-mono text-[12px] text-muted-foreground"
          title={tab.path}
        >
          {tab.path}
        </span>
        {asRoot && (
          <span
            className="flex shrink-0 items-center gap-1 text-[11.5px] text-warning"
            title={tr("Saves in this tab go through sudo")}
          >
            <Lock className="size-3" /> root
          </span>
        )}
        {!tab.file.writable && !asRoot && (
          <span
            className="flex shrink-0 items-center gap-1 text-[11.5px] text-warning"
            title={tr(
              "From its owner and permissions, your login probably cannot save this file",
            )}
          >
            <Lock className="size-3" /> {tr("Probably read-only")}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <Tooltip content={tr("Wrap long lines")}>
            <Button
              size="icon-xs"
              variant={wrap ? "secondary" : "ghost"}
              onClick={toggleWrap}
              aria-label={tr("Wrap long lines")}
              aria-pressed={wrap}
            >
              <WrapText />
            </Button>
          </Tooltip>
          <Tooltip content={tr("Reload from disk")}>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={busy}
              onClick={() => void reload()}
              aria-label={tr("Reload from disk")}
            >
              <RefreshCw />
            </Button>
          </Tooltip>
          <Tooltip content={tr("Save")} shortcut="Ctrl S">
            <Button
              size="sm"
              className="h-6 px-2 text-xs"
              disabled={busy || !dirty}
              onClick={() => void save()}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Save />}{" "}
              {tr("Save")}
            </Button>
          </Tooltip>
        </span>
      </div>

      <div
        ref={parent}
        className="min-h-0 flex-1 overflow-hidden"
        style={{ fontSize }}
      />

      <div className="flex h-6 shrink-0 items-center gap-4 border-t px-3 text-[11px] text-muted-foreground tabular-nums">
        <span>{dirty ? tr("Not saved") : tr("Saved")}</span>
        <span className="ml-auto">{position}</span>
        <span>{crlf ? "CRLF" : "LF"}</span>
        <span>{languageName ?? tr("Plain text")}</span>
      </div>

      <Dialog open={!!conflict} onOpenChange={(o) => !o && setConflict(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {theirs
                ? tr(
                    local
                      ? "{name} changed on this computer"
                      : "{name} changed on {where}",
                    names,
                  )
                : tr(
                    local
                      ? "{name} was deleted on this computer"
                      : "{name} was deleted on {where}",
                    names,
                  )}
            </DialogTitle>
            <DialogDescription>
              {theirs
                ? tr(
                    "Someone or something else changed this file after you opened it. Nothing has been written yet.",
                  )
                : tr(
                    "It is gone since you opened it. Saving creates it again.",
                  )}
            </DialogDescription>
          </DialogHeader>
          {conflict && theirs && (
            <div className="min-h-0 px-5">
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {tr("What overwriting would change")}
              </p>
              {theirs.text.length + conflict.mine.length > MAX_DIFF ? (
                <p className="text-[13px]">
                  {tr("The file is too large to compare here.")}
                </p>
              ) : (
                <DiffView before={theirs.text} after={conflict.mine} />
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setConflict(null)}>
              {tr("Cancel")}
            </Button>
            {theirs && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  show(theirs);
                  setConflict(null);
                }}
              >
                {tr("Discard mine, load theirs")}
              </Button>
            )}
            <Button
              variant={theirs ? "destructive" : "default"}
              size="sm"
              disabled={busy}
              onClick={() => void save(theirs?.version ?? null)}
            >
              {theirs ? tr("Overwrite") : tr("Create again")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
