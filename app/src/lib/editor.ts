import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ComponentType } from "react";
import { create } from "zustand";
import { confirmDestructive } from "@/components/confirm-dialog";
import { closeSftp, isLost, openSftp, type Side } from "@/lib/files";
import type { OpenFailure } from "@/lib/sessions";
import { setCloseGuard, useTabs, type EditorTab } from "@/lib/tabs";
import { tr } from "@/lib/i18n";

export interface TextFile {
  /** Canonical path, with symlinks resolved. */
  path: string;
  text: string;
  /** Identifies this content; a save names the version it started from. */
  version: string;
  /** A guess; the server decides on save. */
  writable: boolean;
}

export type SaveOutcome =
  | { status: "saved"; version: string }
  /** Changed (or, with null, deleted) by someone else; nothing was written. */
  | { status: "conflict"; current: { text: string; version: string } | null };

export const readText = (
  side: Side,
  sftpId: string | null,
  path: string,
): Promise<TextFile> =>
  side === "local"
    ? invoke("local_read_text", { path })
    : invoke("sftp_read_text", { id: sftpId, path });

export const writeText = (
  side: Side,
  sftpId: string | null,
  path: string,
  text: string,
  base: string | null,
  /** Through sudo, with the host's sudo setting. Remote files only. */
  asRoot = false,
): Promise<SaveOutcome> =>
  side === "local"
    ? invoke("local_write_text", { path, text, base })
    : invoke(asRoot ? "sftp_write_text_root" : "sftp_write_text", {
        id: sftpId,
        path,
        text,
        base,
      });

/** The login may not write the file; root could. */
export const isDenied = (e: unknown) => /^permission denied$/i.test(String(e));

/** The editor's view, once loaded. */
export const useEditorView = create<{
  View: ComponentType<{ tab: EditorTab; visible: boolean }> | null;
}>(() => ({ View: null }));

/** Loads the editor with the first file that is opened, to keep the start fast. */
export async function loadEditor(): Promise<void> {
  if (useEditorView.getState().View) return;
  const { EditorView } = await import("@/views/editor-view");
  useEditorView.setState({ View: EditorView });
}

/** Why a new SFTP session could not be opened, as one line. */
function failureText(f: OpenFailure): string {
  return "message" in f && f.message
    ? f.message
    : "Open a terminal or the files of this host to connect again.";
}

/**
 * Runs `fn` with an SFTP session; when the connection is gone, opens a new
 * one and tries once more. Resolves with the session to use from then on.
 */
export async function withSftp<T>(
  hostId: string,
  sftpId: string,
  fn: (sftpId: string) => Promise<T>,
): Promise<{ sftpId: string; value: T }> {
  try {
    return { sftpId, value: await fn(sftpId) };
  } catch (e) {
    if (!isLost(e)) throw e;
  }
  const opened = await openSftp({ hostId }).catch((f: OpenFailure) => {
    throw new Error(`Could not reconnect. ${failureText(f)}`);
  });
  try {
    return { sftpId: opened.sftpId, value: await fn(opened.sftpId) };
  } catch (e) {
    void closeSftp(opened.sftpId);
    throw e;
  }
}

// ---- Unsaved changes -------------------------------------------------------

/** Ids of editor tabs with unsaved changes. */
export const useDirty = create<{ ids: ReadonlySet<string> }>(() => ({
  ids: new Set(),
}));

export function setDirty(tabId: string, dirty: boolean) {
  const { ids } = useDirty.getState();
  if (ids.has(tabId) === dirty) return;
  const next = new Set(ids);
  if (dirty) next.add(tabId);
  else next.delete(tabId);
  useDirty.setState({ ids: next });
  // The app asks before it quits with unsaved changes.
  if (isTauri() && (ids.size === 0) !== (next.size === 0))
    void invoke("set_unsaved", { unsaved: next.size > 0 });
}

/** Resolves true when nothing is unsaved or the user gives the changes up. */
export async function confirmLosingChanges(confirm: string): Promise<boolean> {
  const { ids } = useDirty.getState();
  if (!ids.size) return true;
  const names = useTabs
    .getState()
    .tabs.flatMap((t) => (t.kind === "editor" && ids.has(t.id) ? t.name : []));
  return confirmDestructive({
    title: tr("Discard unsaved changes?"),
    description: tr("Not saved yet: {names}.", { names: names.join(", ") }),
    confirm,
  });
}

setCloseGuard(async (tab) => {
  if (tab.kind !== "editor" || !useDirty.getState().ids.has(tab.id))
    return true;
  return confirmDestructive({
    title: tr("Close {name} without saving?", { name: tab.name }),
    description: tr("Your changes to this file will be lost."),
    confirm: tr("Discard changes"),
  });
});

/** Answers the app when it is asked to quit with unsaved changes. */
export function watchQuit(): () => void {
  if (!isTauri()) return () => {};
  let asking = false;
  const unlisten = listen("app://confirm-quit", () => {
    if (asking) return;
    asking = true;
    void confirmLosingChanges(tr("Discard and quit"))
      .then((ok) => (ok ? invoke("quit_app") : undefined))
      .finally(() => (asking = false));
  });
  return () => void unlisten.then((stop) => stop());
}
