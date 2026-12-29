import { Check, Keyboard, Minus, Plus } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { openShortcuts } from "@/components/shortcuts-dialog";
import { TelegramSettings } from "@/components/telegram-settings";
import { Toggle } from "@/components/ui/toggle";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { UNLOCK_METHOD, useAppSettings } from "@/lib/app-settings";
import {
  FONT_SIZE,
  useTerminalSettings,
  type CursorStyle,
} from "@/lib/terminal-settings";
import { SCHEMES, type Scheme, type SchemeId } from "@/lib/terminal-themes";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  LANGUAGES,
  setLang,
  tr,
  trError,
  useLang,
  type Lang,
} from "@/lib/i18n";

export const useSettingsDialog = create<{ open: boolean }>(() => ({
  open: false,
}));

export const openSettings = () => useSettingsDialog.setState({ open: true });

const CHOICES = Object.keys(SCHEMES) as SchemeId[];

export function SettingsDialog() {
  const open = useSettingsDialog((s) => s.open);
  const lang = useLang((s) => s.lang);
  const settings = useTerminalSettings();
  const current = useTheme((s) => s.schemes[s.theme]);
  const setScheme = useTheme((s) => s.setScheme);
  const app = useAppSettings();
  const loadApp = useAppSettings((s) => s.load);

  useEffect(() => {
    if (open) void loadApp().catch(() => {});
  }, [open, loadApp]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => useSettingsDialog.setState({ open: o })}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tr("Settings")}</DialogTitle>
          <DialogDescription>
            {tr("Appearance and app behaviour. Changes apply right away.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 overflow-y-auto px-5 pb-5">
          <section className="space-y-2">
            <Label>{tr("Language")}</Label>
            <div className="max-w-64">
              <Segmented<Lang>
                value={lang}
                options={LANGUAGES}
                onChange={(l) =>
                  void setLang(l).catch((e: unknown) => toast.error(trError(e)))
                }
              />
            </div>
          </section>

          <section className="space-y-2">
            <Label>{tr("Color scheme")}</Label>
            <p className="text-[11.5px] text-muted-foreground">
              {tr(
                "Colors the whole app. The sun / moon button switches between the light and the dark scheme you picked last.",
              )}
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {CHOICES.map((id) => (
                <SchemeCard
                  key={id}
                  scheme={SCHEMES[id]}
                  name={SCHEMES[id].name}
                  selected={current === id}
                  onSelect={() => setScheme(id)}
                />
              ))}
            </div>
          </section>

          <div className="grid gap-5 sm:grid-cols-2">
            <section className="space-y-2">
              <Label>{tr("Font size")}</Label>
              <div className="flex h-8 items-center gap-2">
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={tr("Smaller")}
                  disabled={settings.fontSize <= FONT_SIZE.min}
                  onClick={() =>
                    settings.set({ fontSize: settings.fontSize - 1 })
                  }
                >
                  <Minus />
                </Button>
                <span className="w-12 text-center font-mono text-sm tabular-nums">
                  {settings.fontSize}px
                </span>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={tr("Larger")}
                  disabled={settings.fontSize >= FONT_SIZE.max}
                  onClick={() =>
                    settings.set({ fontSize: settings.fontSize + 1 })
                  }
                >
                  <Plus />
                </Button>
              </div>
            </section>
            <section className="space-y-2">
              <Label>{tr("Cursor")}</Label>
              <Segmented<CursorStyle>
                value={settings.cursorStyle}
                onChange={(cursorStyle) => settings.set({ cursorStyle })}
                options={[
                  { value: "bar", label: tr("Bar") },
                  { value: "block", label: tr("Block") },
                  { value: "underline", label: tr("Underline") },
                ]}
              />
            </section>
          </div>

          <section className="flex items-center gap-3 border-t pt-4">
            <div className="flex-1">
              <Label>{tr("Shortcuts")}</Label>
              <p className="text-[11.5px] text-muted-foreground">
                {tr(
                  "Choose your own keys for the terminal and the app, such as copy and paste.",
                )}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                useSettingsDialog.setState({ open: false });
                openShortcuts();
              }}
            >
              <Keyboard /> {tr("Customize…")}
            </Button>
          </section>

          <section className="space-y-1 border-t pt-4">
            <Toggle
              checked={settings.autoReconnect}
              onChange={(autoReconnect) => settings.set({ autoReconnect })}
              label={tr("Reconnect automatically")}
              hint={tr(
                "When a connection drops, try again with growing pauses until it is back.",
              )}
            />
            <Toggle
              checked={settings.restoreTabs}
              onChange={(restoreTabs) => {
                settings.set({ restoreTabs });
                if (!restoreTabs) {
                  try {
                    localStorage.removeItem("termly.tabs");
                  } catch {
                    // Nothing saved to remove.
                  }
                }
              }}
              label={tr("Restore tabs on start")}
              hint={tr(
                "Reopen the tabs and split panes you had open last time.",
              )}
            />
          </section>

          {app.settings && (
            <section className="space-y-1 border-t pt-4">
              <Toggle
                checked={app.settings.runInBackground}
                onChange={(runInBackground) => {
                  app
                    .set({ runInBackground })
                    .catch((e: unknown) => toast.error(trError(e)));
                }}
                label={tr("Keep running in the background")}
                hint={tr(
                  "Closing the window leaves Termly in the system tray (menu bar on macOS), so AI agents can still reach your servers. Approvals arrive as notifications. Quit from the tray icon.",
                )}
              />
              {UNLOCK_METHOD && (
                <Toggle
                  checked={app.settings.requireUnlock}
                  onChange={(requireUnlock) => {
                    app
                      .set({ requireUnlock })
                      .catch((e: unknown) => toast.error(trError(e)));
                  }}
                  label={tr("Require {method} for saved passwords", {
                    method: UNLOCK_METHOD,
                  })}
                  hint={tr(
                    "Before Termly uses a saved password, key passphrase or sudo password, {method} confirms it is you. One confirmation lasts 15 minutes.",
                    { method: UNLOCK_METHOD },
                  )}
                />
              )}
            </section>
          )}

          <TelegramSettings />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SchemeCard({
  scheme,
  name,
  selected,
  onSelect,
}: {
  scheme: Scheme;
  name: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const c = scheme.colors;
  const palette = [c.red, c.green, c.yellow, c.blue, c.magenta, c.cyan];
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "group overflow-hidden rounded-lg border text-left transition-shadow",
        selected
          ? "border-primary ring-2 ring-primary/30"
          : "hover:border-foreground/25",
      )}
    >
      <div
        className="space-y-0.5 px-2.5 py-2 font-mono text-[10.5px] leading-snug"
        style={{ background: c.background, color: c.foreground }}
      >
        <div>
          <span style={{ color: c.green }}>forge@web</span>
          <span style={{ color: c.brightBlack }}>:</span>
          <span style={{ color: c.blue }}>~/app</span>
          <span>$ ls</span>
        </div>
        <div>
          <span style={{ color: c.blue }}>public</span>{" "}
          <span style={{ color: c.green }}>deploy.sh</span>{" "}
          <span style={{ color: c.magenta }}>.env</span>
        </div>
        <div>
          <span style={{ color: c.red }}>error</span>{" "}
          <span style={{ color: c.yellow }}>warn</span>{" "}
          <span style={{ color: c.cyan }}>info</span>
          <span
            className="ml-1 inline-block h-[1.05em] w-[2px] translate-y-[2px]"
            style={{ background: c.cursor }}
          />
        </div>
        <div className="flex gap-1 pt-1">
          {palette.map((color, i) => (
            <span
              key={i}
              className="size-2 rounded-full"
              style={{ background: color }}
            />
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between border-t bg-card px-2.5 py-1.5 text-xs">
        <span className="font-medium">{name}</span>
        {selected && <Check className="size-3.5 text-primary" />}
      </div>
    </button>
  );
}
