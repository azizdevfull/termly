import { isTauri } from "@tauri-apps/api/core";
import type { Update } from "@tauri-apps/plugin-updater";
import { toast } from "sonner";

const SKIP_KEY = "termly.updater.skipVersion";

function skipped(): string | null {
  try {
    return localStorage.getItem(SKIP_KEY);
  } catch {
    return null;
  }
}

function skip(version: string) {
  try {
    localStorage.setItem(SKIP_KEY, version);
  } catch {
    // Not remembering the choice only means asking again next start.
  }
}

/**
 * Checks GitHub Releases for a newer signed build. Automatic checks stay
 * silent unless an update exists; `manual` also reports "up to date" and errors.
 */
export async function checkForUpdates(manual = false): Promise<void> {
  if (!isTauri()) {
    if (manual) toast.info("Updates are available in the desktop app.");
    return;
  }
  const [{ check }, { getVersion }] = await Promise.all([
    import("@tauri-apps/plugin-updater"),
    import("@tauri-apps/api/app"),
  ]);
  const current = await getVersion();
  let update: Update | null;
  try {
    update = await check({ timeout: 15000 });
  } catch (e) {
    if (manual)
      toast.error("Could not check for updates", { description: String(e) });
    else console.warn("update check failed", e);
    return;
  }
  if (!update) {
    if (manual) toast.success(`Termly ${current} is the latest version`);
    return;
  }
  if (!manual && skipped() === update.version) return;

  const found = update;
  const notes = (found.body ?? "")
    .split("\n")
    .map((l) => l.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(" · ");
  toast(`Termly ${found.version} is available`, {
    description: notes || `You have ${current}.`,
    duration: Infinity,
    action: { label: "Update now", onClick: () => void install(found) },
    cancel: { label: "Later", onClick: () => skip(found.version) },
  });
}

async function install(update: Update): Promise<void> {
  const label = `Downloading Termly ${update.version}…`;
  const id = toast.loading(label);
  let total = 0;
  let got = 0;
  try {
    await update.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength ?? 0;
      else if (ev.event === "Progress") {
        got += ev.data.chunkLength;
        if (total)
          toast.loading(`${label} ${Math.round((got / total) * 100)}%`, {
            id,
          });
      } else toast.loading("Installing… Termly will restart", { id });
    });
    // On Windows the installer closes the app itself; elsewhere restart explicitly.
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) {
    toast.error("Update failed", { id, description: String(e) });
  }
}
