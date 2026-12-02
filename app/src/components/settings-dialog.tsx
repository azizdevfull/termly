import { Check, Minus, Plus } from "lucide-react";
import { create } from "zustand";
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
import {
  FONT_SIZE,
  useTerminalSettings,
  type CursorStyle,
} from "@/lib/terminal-settings";
import {
  SCHEMES,
  resolveScheme,
  type Scheme,
  type SchemeChoice,
  type SchemeId,
} from "@/lib/terminal-themes";
import type { Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const useSettingsDialog = create<{ open: boolean }>(() => ({
  open: false,
}));

export const openSettings = () => useSettingsDialog.setState({ open: true });

const CHOICES: SchemeChoice[] = [
  "auto",
  ...(Object.keys(SCHEMES) as SchemeId[]),
];

export function SettingsDialog({ theme }: { theme: Theme }) {
  const open = useSettingsDialog((s) => s.open);
  const settings = useTerminalSettings();

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => useSettingsDialog.setState({ open: o })}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Terminal appearance. Changes apply to open tabs right away.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 overflow-y-auto px-5 pb-5">
          <section className="space-y-2">
            <Label>Color scheme</Label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {CHOICES.map((id) => (
                <SchemeCard
                  key={id}
                  scheme={resolveScheme(id, theme)}
                  name={id === "auto" ? "Match app" : SCHEMES[id].name}
                  selected={settings.scheme === id}
                  onSelect={() => settings.set({ scheme: id })}
                />
              ))}
            </div>
          </section>

          <div className="grid gap-5 sm:grid-cols-2">
            <section className="space-y-2">
              <Label>Font size</Label>
              <div className="flex h-8 items-center gap-2">
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label="Smaller"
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
                  aria-label="Larger"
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
              <Label>Cursor</Label>
              <Segmented<CursorStyle>
                value={settings.cursorStyle}
                onChange={(cursorStyle) => settings.set({ cursorStyle })}
                options={[
                  { value: "bar", label: "Bar" },
                  { value: "block", label: "Block" },
                  { value: "underline", label: "Underline" },
                ]}
              />
            </section>
          </div>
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
