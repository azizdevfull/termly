import type { Host } from "@/lib/hosts";
import { toolLabel, type Activity } from "@/lib/mcp";
import { dateLocale, tr, trError } from "@/lib/i18n";
import css from "@/replay/player.css?raw";
import player from "@/replay/player.js?raw";
import type { ReplayData, ReplayStep } from "@/replay/player.js";

/** One stretch of work of one agent. */
export interface Session {
  id: string;
  agent: string;
  hosts: string[];
  entries: Activity[];
}

/** A longer pause starts a new session. */
const PAUSE = 30 * 60 * 1000;

const hostsOf = (a: Activity) => a.host?.split(", ") ?? [];

/** Groups the log into sessions, newest first. */
export function sessionsOf(log: Activity[]): Session[] {
  const sorted = log
    .filter((a) => a.agentId !== "user")
    // A plan is logged after its steps but comes before them.
    .sort(
      (a, b) =>
        a.ts - b.ts ||
        Number(b.tool === "run_plan") - Number(a.tool === "run_plan"),
    );
  const open = new Map<string, Session & { until: number }>();
  const all: Session[] = [];
  for (const a of sorted) {
    const key = a.agentId ?? a.agent;
    let s = open.get(key);
    if (!s || a.ts > s.until + PAUSE) {
      s = { id: a.id, agent: a.agent, hosts: [], entries: [], until: 0 };
      open.set(key, s);
      all.push(s);
    }
    s.entries.push(a);
    s.until = Math.max(s.until, a.ts + (a.durationMs ?? 0));
    for (const h of hostsOf(a)) if (!s.hosts.includes(h)) s.hosts.push(h);
  }
  return all.sort((a, b) => b.entries[0].ts - a.entries[0].ts);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replaces the names and addresses of the servers in `s` and of the saved
 * hosts, and every IP address, in all texts of a session.
 */
export function anonymize(
  s: Session,
  saved: Pick<Host, "alias" | "address">[],
): Session {
  const aliases = [...s.hosts];
  for (const h of saved) if (!aliases.includes(h.alias)) aliases.push(h.alias);
  const known = aliases.flatMap((name, i) => {
    const alias = `server-${i + 1}`;
    const address = saved.find((h) => h.alias === name)?.address;
    return [
      { name, alias },
      ...(address && address !== "localhost" && address !== "127.0.0.1"
        ? [{ name: address, alias }]
        : []),
    ];
  });
  // Longer names first, so `web` does not break up `web-db`.
  const names = known.sort((a, b) => b.name.length - a.name.length);
  const byName = new Map(names.map((n) => [n.name.toLowerCase(), n.alias]));
  const nameRe =
    names.length > 0
      ? new RegExp(
          `(^|[^A-Za-z0-9])(${names.map((n) => escapeRe(n.name)).join("|")})(?![A-Za-z0-9])`,
          "gi",
        )
      : null;
  const clean = (text: string): string =>
    (nameRe
      ? text.replace(
          nameRe,
          (_, before: string, name: string) =>
            before + (byName.get(name.toLowerCase()) ?? "server"),
        )
      : text
    )
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, (ip) =>
        ip === "127.0.0.1" || ip === "0.0.0.0" ? ip : "x.x.x.x",
      )
      .replace(
        /(^|[^\w:.])(?=[0-9a-f:]*::[0-9a-f]|(?:[0-9a-f]+:){4})[0-9a-f:]{3,}/gi,
        "$1x::x",
      );
  const maybe = (text: string | null) => (text === null ? null : clean(text));
  return {
    ...s,
    hosts: s.hosts.map((_, i) => `server-${i + 1}`),
    entries: s.entries.map((a) => ({
      ...a,
      host: maybe(a.host),
      detail: clean(a.detail),
      reason: maybe(a.reason),
      output: maybe(a.output),
      error: maybe(a.error),
      change: a.change && {
        ...a.change,
        path: clean(a.change.path),
        old: maybe(a.change.old),
        new: clean(a.change.new),
      },
    })),
  };
}

/** Drops command output and file contents. */
export const withoutOutput = (s: Session): Session => ({
  ...s,
  entries: s.entries.map((a) => ({ ...a, output: null, change: null })),
});

export const stepCount = (n: number) =>
  n === 1 ? tr("{n} step", { n }) : tr("{n} steps", { n });

function decision(a: Activity): string {
  if (a.status === "denied") {
    if (a.decidedBy === "timeout") return tr("No answer in time");
    if (a.decidedBy === "kill switch") return tr("Stopped by the kill switch");
    return a.tool === "suggest_command"
      ? tr("You dismissed it")
      : tr("You denied it");
  }
  if (a.tool === "suggest_command") return tr("You took the suggestion");
  return a.edited ? tr("You edited and approved it") : tr("You approved it");
}

function statusText(a: Activity): string {
  const took =
    a.durationMs === null ? "" : ` · ${(a.durationMs / 1000).toFixed(1)}s`;
  if (a.status === "denied") return tr("Did not run");
  if (a.status === "failed") return tr("Failed") + took;
  return a.exitStatus
    ? `${tr("Exit")} ${a.exitStatus}${took}`
    : `✓ ${tr("Done")}${took}`;
}

function step(a: Activity): ReplayStep {
  return {
    host: a.host ?? "",
    tool: toolLabel(a.tool),
    time: new Date(a.ts).toLocaleTimeString(dateLocale()),
    command: a.detail,
    reason: a.reason,
    asked:
      a.tool !== "read_terminal" &&
      ["user", "timeout", "kill switch"].includes(a.decidedBy ?? ""),
    decision: decision(a),
    state:
      a.status === "denied"
        ? "denied"
        : a.status === "failed" || a.exitStatus
          ? "problem"
          : "ok",
    status: statusText(a),
    ms: a.durationMs,
    output: a.output || null,
    error: a.error && trError(a.error),
    change: a.change ?? null,
  };
}

export function replayData(s: Session): ReplayData {
  const steps = s.entries.map(step);
  const approved = s.entries.filter(
    (a, i) => steps[i].asked && a.status !== "denied",
  ).length;
  const denied = s.entries.filter((a) => a.status === "denied").length;
  return {
    title: `${s.agent} · ${s.hosts.join(", ")}`,
    subtitle: [
      new Date(s.entries[0].ts).toLocaleString(dateLocale(), {
        dateStyle: "medium",
        timeStyle: "short",
      }),
      stepCount(steps.length),
      ...(approved ? [tr("{n} approved", { n: approved })] : []),
      ...(denied ? [tr("{n} denied", { n: denied })] : []),
    ].join(" · "),
    steps,
    labels: {
      play: tr("Play"),
      pause: tr("Pause"),
      next: tr("Next step"),
      previous: tr("Previous step"),
      position: tr("Position"),
      speed: tr("Speed"),
      waiting: tr("Waiting for your approval…"),
      created: tr("New file"),
      unknown: tr("The previous version was not recorded"),
    },
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A web page that plays the replay without the app or the network. */
export function replayPage(s: Session, lang: string): string {
  const data: ReplayData = {
    ...replayData(s),
    link: {
      text: "Termly",
      url: "https://github.com/azizdevfull/termly",
    },
  };
  // `<` would let a text end the script element.
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(data.title)}</title>
<style>html,body{height:100%;margin:0;background:#12141a}</style>
</head>
<body>
<script type="module">
${player}
mountReplay(document.body, ${json(data)}, ${json(css)});
</script>
</body>
</html>
`;
}

/** File name without the extension, e.g. `termly-replay-2026-12-30-1405`. */
export function replayName(s: Session): string {
  const d = new Date(s.entries[0].ts);
  const two = (n: number) => String(n).padStart(2, "0");
  return `termly-replay-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
}
