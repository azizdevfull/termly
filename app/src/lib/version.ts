import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { CHANGELOG, changesOf, plain } from "@/lib/changelog";
import { useTabs } from "@/lib/tabs";
import { tr } from "@/lib/i18n";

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
            const release = CHANGELOG.find((r) => r.version === v);
            const changes = release ? changesOf(release) : [];
            toast.success(tr("Termly updated to {version}", { version: v }), {
              description: changes
                .slice(0, 4)
                .map((c) => `• ${plain(c.text)}`)
                .join("\n"),
              duration: 12000,
              action: {
                label: tr("What's new"),
                onClick: () => useTabs.getState().openWhatsNew(),
              },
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
