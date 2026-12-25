import type { Scheme } from "@/lib/terminal-themes";

type Rgb = [number, number, number];

/** Reads `#rrggbb`; an alpha part is ignored. */
const rgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

/** `share` (0 to 1) of `a`, the rest `b`. */
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  const part = (i: 0 | 1 | 2) =>
    Math.round(x[i] * share + y[i] * (1 - share))
      .toString(16)
      .padStart(2, "0");
  return `#${part(0)}${part(1)}${part(2)}`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Moves `color` towards `to` only as far as `min` contrast on `on` needs. */
function readable(color: string, on: string, to: string, min: number): string {
  for (let share = 0; share < 1; share += 0.05) {
    const c = mix(to, color, share);
    if (contrast(c, on) >= min) return c;
  }
  return to;
}

/** The text color that reads best on a button of color `on`. */
const textOn = (on: string) =>
  contrast("#ffffff", on) >= contrast("#111111", on) ? "#ffffff" : "#111111";

/** The app's CSS variables, worked out from a terminal color scheme. */
export function appColors({ kind, colors: c }: Scheme): Record<string, string> {
  const dark = kind === "dark";
  const bg = c.background;
  const strongest = dark ? "#ffffff" : "#000000";
  // Some schemes have soft text on purpose; the small text here needs more.
  const fg = readable(c.foreground, bg, strongest, 7);
  /** The background with a little of the text color in it. */
  const layer = (share: number) => mix(fg, bg, share);
  const raised = dark ? layer(0.03) : mix("#ffffff", bg, 0.5);
  const popover = dark ? layer(0.05) : raised;
  const accent = layer(dark ? 0.11 : 0.07);
  // Colored and dimmed text also sits on hovered rows, the hardest place.
  const onAccent = (color: string, min: number) =>
    readable(color, accent, fg, min);
  const primary = onAccent(c.blue, 4);
  const destructive = onAccent(c.red, 4);
  const success = onAccent(c.green, 4);

  return {
    "--background": bg,
    "--foreground": fg,
    "--card": raised,
    "--card-foreground": fg,
    "--popover": popover,
    "--popover-foreground": fg,
    "--primary": primary,
    "--primary-foreground": textOn(primary),
    "--secondary": layer(dark ? 0.1 : 0.06),
    "--secondary-foreground": fg,
    "--muted": layer(dark ? 0.08 : 0.05),
    "--muted-foreground": onAccent(layer(0.6), 4.5),
    "--accent": accent,
    "--accent-foreground": fg,
    "--destructive": destructive,
    "--destructive-foreground": textOn(destructive),
    "--success": success,
    "--success-foreground": textOn(success),
    "--warning": onAccent(c.yellow, 4),
    "--border": layer(dark ? 0.14 : 0.13),
    "--input": layer(dark ? 0.18 : 0.16),
    "--ring": primary,
    "--sidebar": layer(0.025),
    "--rail": dark ? mix("#000000", bg, 0.12) : layer(0.05),
    "--grid-header": layer(0.03),
    "--grid-row-alt": layer(0.015),
    "--syntax-keyword": readable(c.magenta, bg, fg, 4),
    "--syntax-string": readable(c.green, bg, fg, 4),
    "--syntax-number": readable(c.yellow, bg, fg, 4),
    "--syntax-function": readable(c.blue, bg, fg, 4),
    "--syntax-comment": readable(c.brightBlack, bg, fg, 3.5),
  };
}
