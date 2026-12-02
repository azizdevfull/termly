import { Command, Moon, Settings, Sun } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { openSettings } from "@/components/settings-dialog";
import { Button } from "@/components/ui/button";
import { Kbd, Tooltip } from "@/components/ui/misc";
import type { Theme } from "@/lib/theme";

export function TitleBar({
  theme,
  onToggleTheme,
}: {
  theme: Theme;
  onToggleTheme: () => void;
}) {
  return (
    <div
      className="flex h-10 shrink-0 items-center gap-3 border-b bg-rail px-3"
      data-tauri-drag-region
    >
      <div className="flex items-center gap-2" data-tauri-drag-region>
        <BrandMark />
        <span className="text-[13px] font-semibold">Termly</span>
      </div>
      <Tooltip content="Command palette arrives in Phase 3">
        <button
          type="button"
          aria-disabled
          className="mx-auto flex h-7 w-full max-w-md cursor-default items-center gap-2 rounded-lg border bg-background/70 px-2.5 text-[13px] text-muted-foreground dark:bg-input/20"
        >
          <Command className="size-3.5" />
          Search hosts, run commands…
          <Kbd className="ml-auto">Ctrl K</Kbd>
        </button>
      </Tooltip>
      <div className="flex items-center">
        <Tooltip content={theme === "dark" ? "Light theme" : "Dark theme"}>
          <Button size="icon-sm" variant="ghost" onClick={onToggleTheme}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>
        <Tooltip content="Settings">
          <Button size="icon-sm" variant="ghost" onClick={openSettings}>
            <Settings />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
