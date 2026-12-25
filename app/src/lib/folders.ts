import { toast } from "sonner";
import { create } from "zustand";
import { ask } from "@/components/ask-dialog";
import { useHosts, type Host } from "@/lib/hosts";
import { tr, trError } from "@/lib/i18n";

const KEY = "termly.folders";

interface FolderPrefs {
  /** Folders shown closed. */
  collapsed: string[];
  /** Folders made with "New folder" that have no hosts yet. */
  empty: string[];
}

function load(): FolderPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    const list = (x: unknown) =>
      Array.isArray(x)
        ? x.filter((f): f is string => typeof f === "string")
        : [];
    return { collapsed: list(v.collapsed), empty: list(v.empty) };
  } catch {
    return { collapsed: [], empty: [] };
  }
}

export const useFolders = create<FolderPrefs>(load);
useFolders.subscribe((s) => {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ collapsed: s.collapsed, empty: s.empty }),
    );
  } catch {
    // Folders still work; their open state is just not remembered.
  }
});

export const without = (list: string[], name: string) =>
  list.filter((f) => f !== name);

/** Every folder, sorted: the ones in use plus empty ones the user made. */
export function folderNames(hosts: Host[], empty: string[]): string[] {
  const names = new Set<string>(empty);
  for (const h of hosts) if (h.folder) names.add(h.folder);
  return [...names].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }),
  );
}

/** Puts hosts into `folder` (null = top level). */
export async function moveTo(ids: string[], folder: string | null) {
  const name = folder?.trim() || null;
  try {
    await useHosts.getState().move(ids, name);
    if (name)
      useFolders.setState((s) => ({
        empty: without(s.empty, name),
        collapsed: without(s.collapsed, name),
      }));
  } catch (e) {
    toast.error(tr("Could not move the host"), { description: trError(e) });
  }
}

/** Asks for a folder name; null if cancelled. */
export async function askFolderName(
  title: string,
  initial = "",
): Promise<string | null> {
  const name = await ask({
    title,
    confirm: initial ? tr("Rename") : tr("Create"),
    input: { placeholder: tr("Folder name"), initial },
  });
  return name?.trim().slice(0, 64) || null;
}

export async function newFolder() {
  const name = await askFolderName(tr("New folder"));
  if (!name) return;
  const used = useHosts.getState().hosts.some((h) => h.folder === name);
  useFolders.setState((s) => ({
    empty: used || s.empty.includes(name) ? s.empty : [...s.empty, name],
    collapsed: without(s.collapsed, name),
  }));
}

export async function renameFolder(name: string) {
  const to = await askFolderName(tr('Rename folder "{name}"', { name }), name);
  if (!to || to === name) return;
  useFolders.setState((s) => ({
    collapsed: s.collapsed.includes(name)
      ? [...without(s.collapsed, name), to]
      : s.collapsed,
    empty: s.empty.includes(name) ? [...without(s.empty, name), to] : s.empty,
  }));
  const ids = useHosts
    .getState()
    .hosts.filter((h) => h.folder === name)
    .map((h) => h.id);
  if (ids.length) await moveTo(ids, to);
}

export async function removeFolder(name: string) {
  const ids = useHosts
    .getState()
    .hosts.filter((h) => h.folder === name)
    .map((h) => h.id);
  if (ids.length) {
    const ok = await ask({
      title: tr('Remove folder "{name}"?', { name }),
      description: tr(
        "Its {n} host(s) move to the top level. Nothing is deleted.",
        { n: ids.length },
      ),
      confirm: tr("Remove folder"),
    });
    if (ok === null) return;
  }
  useFolders.setState((s) => ({
    empty: without(s.empty, name),
    collapsed: without(s.collapsed, name),
  }));
  if (ids.length) await moveTo(ids, null);
}
