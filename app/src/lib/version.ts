import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { toast } from "sonner";
import releaseNotes from "../../release-notes.md?raw";

const LAST_KEY = "termly.lastVersion";

/** App version from Tauri; shows "what's new" once after an update. */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    void import("@tauri-apps/api/app")
      .then((m) => m.getVersion())
      .then((v) => {
        setVersion(v);
        try {
          const last = localStorage.getItem(LAST_KEY);
          if (last && last !== v) {
            toast.success(`Termly updated to ${v}`, {
              description: releaseNotes.replace(/^- /gm, "• ").trim(),
              duration: 12000,
            });
          }
          localStorage.setItem(LAST_KEY, v);
        } catch {
          // Without storage the "what's new" toast is simply skipped.
        }
      });
  }, []);

  return version;
}
