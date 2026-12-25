import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Bug, CirclePlay, Code, Globe, Send, Star } from "lucide-react";
import { toast } from "sonner";
import { create } from "zustand";
import avatar from "@/assets/author.png";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { tr, trError, type TextKey } from "@/lib/i18n";

/** Every link must also be allowed in `src-tauri/capabilities/default.json`. */
const REPO = "https://github.com/azizdevfull/termly";
const ISSUES = `${REPO}/issues`;

const PROFILES: { icon: ReactNode; label: TextKey; at: string; url: string }[] =
  [
    {
      icon: <Globe />,
      label: "Website",
      at: "azizdevfull.uz",
      url: "https://azizdevfull.uz",
    },
    {
      icon: <Code />,
      label: "GitHub",
      at: "azizdevfull",
      url: "https://github.com/azizdevfull",
    },
    {
      icon: <CirclePlay />,
      label: "YouTube",
      at: "@azizdevfull",
      url: "https://www.youtube.com/@azizdevfull",
    },
    {
      icon: <Send />,
      label: "Telegram",
      at: "@isroilov_azizbek",
      url: "https://t.me/isroilov_azizbek",
    },
  ];

const useSupport = create<{ open: boolean }>(() => ({ open: false }));

export const openSupport = () => useSupport.setState({ open: true });

async function visit(url: string) {
  try {
    if (isTauri()) await openUrl(url);
    else window.open(url, "_blank", "noopener");
  } catch (e) {
    toast.error(tr("Could not open the link"), { description: trError(e) });
  }
}

/** Who makes Termly and how to help: a star, a report, a follow. */
export function SupportDialog() {
  const open = useSupport((s) => s.open);
  return (
    <Dialog open={open} onOpenChange={(o) => useSupport.setState({ open: o })}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Support Termly")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Termly is free and open source. A star on GitHub helps other people find it.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto px-5 pb-5">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void visit(REPO)}>
              <Star /> {tr("Star on GitHub")}
            </Button>
            <Button variant="outline" onClick={() => void visit(ISSUES)}>
              <Bug /> {tr("Report a problem or idea")}
            </Button>
          </div>

          <div className="rounded-xl border bg-card p-4">
            <div className="flex items-center gap-3">
              <img src={avatar} alt="" className="size-12 rounded-full" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{tr("Made by")}</p>
                <p className="font-semibold">Azizbek Isroilov</p>
                <p className="text-xs text-muted-foreground">
                  {tr("Backend Engineer · Uzbekistan")}
                </p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {PROFILES.map((p) => (
                <button
                  key={p.url}
                  type="button"
                  onClick={() => void visit(p.url)}
                  className="flex min-w-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors hover:border-primary/50 hover:bg-accent/50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-primary"
                >
                  {p.icon}
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium">
                      {tr(p.label)}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {p.at}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
