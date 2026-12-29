import { Command, Heart, Moon, Settings, Sun } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { openPalette } from "@/components/command-palette";
import { openSupport } from "@/components/support-dialog";
import { openSettings } from "@/components/settings-dialog";
import { Button } from "@/components/ui/button";
import { Kbd, Tooltip } from "@/components/ui/misc";
import { useKeys } from "@/lib/shortcuts";
import type { Theme } from "@/lib/theme";
import { tr } from "@/lib/i18n";

export function TitleBar({
  theme,
  onToggleTheme,
}: {
  theme: Theme;
  onToggleTheme: () => void;
}) {
  const paletteKeys = useKeys("palette");
  return (
    <div
      className="flex h-10 shrink-0 items-center gap-3 border-b bg-rail px-3"
      data-tauri-drag-region
    >
      <div className="flex items-center gap-2" data-tauri-drag-region>
        <BrandMark />
        <span className="text-[13px] font-semibold">Termly</span>
      </div>
      <button
        type="button"
        onClick={() => openPalette("all")}
        className="mx-auto flex h-7 w-full max-w-md items-center gap-2 rounded-lg border bg-background/70 px-2.5 text-[13px] text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground dark:bg-input/20"
      >
        <Command className="size-3.5" />
        {tr("Search hosts and actions…")}
        {paletteKeys && <Kbd className="ml-auto">{paletteKeys}</Kbd>}
      </button>
      <div className="flex items-center">
        <Tooltip
          content={theme === "dark" ? tr("Light theme") : tr("Dark theme")}
        >
          <Button size="icon-sm" variant="ghost" onClick={onToggleTheme}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>
        <Tooltip content={tr("Support Termly")}>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={openSupport}
            aria-label={tr("Support Termly")}
          >
            <Heart />
          </Button>
        </Tooltip>
        <Tooltip content={tr("Settings")}>
          <Button size="icon-sm" variant="ghost" onClick={openSettings}>
            <Settings />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
