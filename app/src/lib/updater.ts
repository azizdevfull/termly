import { isTauri } from "@tauri-apps/api/core";
import type { Update } from "@tauri-apps/plugin-updater";
import { toast } from "sonner";
import { isMobile } from "@/lib/platform";

const SNOOZE_KEY = "termly.updater.snooze";
/** "Later" hides an update for this long, then Termly asks again. */
const SNOOZE_MS = 12 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 4_000;
const INTERVAL_MS = 30 * 60 * 1000;
/** Minimum gap between checks triggered by focusing the window. */
const FOCUS_GAP_MS = 10 * 60 * 1000;

interface Snooze {
  version: string;
  until: number;
}

function snoozed(version: string): boolean {
  try {
    const s = JSON.parse(
      localStorage.getItem(SNOOZE_KEY) ?? "null",
    ) as Snooze | null;
    return s?.version === version && Date.now() < s.until;
  } catch {
    return false;
  }
}

function snooze(version: string) {
  try {
    const s: Snooze = { version, until: Date.now() + SNOOZE_MS };
    localStorage.setItem(SNOOZE_KEY, JSON.stringify(s));
  } catch {
    // Without storage the prompt simply comes back on the next check.
  }
}

let lastCheck = 0;

/**
 * Checks on startup, every 30 minutes, and when the window regains focus,
 * so a running app learns about releases published after it started.
 */
export function startAutoUpdates(): () => void {
  // Phones get new versions as a new APK, not through the updater.
  if (!isTauri() || isMobile) return () => {};
  const run = () => void checkForUpdates(false);
  const startup = window.setTimeout(run, STARTUP_DELAY_MS);
  const interval = window.setInterval(run, INTERVAL_MS);
  const onFocus = () => {
    if (Date.now() - lastCheck > FOCUS_GAP_MS) run();
  };
  window.addEventListener("focus", onFocus);
  return () => {
    window.clearTimeout(startup);
    window.clearInterval(interval);
    window.removeEventListener("focus", onFocus);
  };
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
  if (isMobile) {
    if (manual)
      toast.info("Install the newest APK from GitHub Releases to update.");
    return;
  }
  const [{ check }, { getVersion }] = await Promise.all([
    import("@tauri-apps/plugin-updater"),
    import("@tauri-apps/api/app"),
  ]);
  const current = await getVersion();
  lastCheck = Date.now();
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
  if (!manual && snoozed(update.version)) return;

  const found = update;
  const notes = (found.body ?? "")
    .split("\n")
    .filter((l) => /^\s*[-*]\s/.test(l))
    .map((l) =>
      l
        .replace(/^\s*[-*]\s*/, "")
        .replace(/\*\*|`/g, "")
        .trim(),
    )
    .filter(Boolean)
    .slice(0, 3)
    .join(" · ");
  // A fixed id keeps repeated checks from stacking the same prompt.
  toast(`Termly ${found.version} is available`, {
    id: `update-${found.version}`,
    description: notes || `You have ${current}.`,
    duration: Infinity,
    action: { label: "Update now", onClick: () => void install(found) },
    cancel: { label: "Later", onClick: () => snooze(found.version) },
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
