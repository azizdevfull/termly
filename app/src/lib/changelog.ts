import raw from "../../../CHANGELOG.md?raw";
import rawUz from "../../../CHANGELOG.uz.md?raw";
import { isUz } from "@/lib/i18n";

export type ChangeKind = "new" | "improved" | "fixed";

export interface Change {
  kind: ChangeKind;
  /** Markdown-lite text: **bold**, `code` (shortcuts in backticks). */
  text: string;
  /** Action id from a trailing `[try:<id>]`. */
  tryIt?: string;
}

export interface Release {
  version: string;
  date: string;
  changes: Change[];
}

const KINDS: Record<string, ChangeKind> = {
  new: "new",
  improved: "improved",
  fixed: "fixed",
};

/** Parses CHANGELOG.md; unknown lines are ignored. */
export function parseChangelog(md: string): Release[] {
  const releases: Release[] = [];
  let kind: ChangeKind = "new";
  for (const line of md.split(/\r?\n/)) {
    const head = /^##\s+v?(\d+\.\d+\.\d+\S*)(?:\s+[—–-]\s+(\S+))?\s*$/.exec(
      line,
    );
    if (head) {
      releases.push({ version: head[1], date: head[2] ?? "", changes: [] });
      kind = "new";
      continue;
    }
    const section = /^###\s+(\w+)/.exec(line);
    if (section) {
      kind = KINDS[section[1].toLowerCase()] ?? kind;
      continue;
    }
    const item = /^[-*]\s+(.*)$/.exec(line);
    const current = releases.at(-1);
    if (!item || !current) continue;
    const tryIt = /\s*\[try:([a-z-]+)\]\s*$/.exec(item[1]);
    current.changes.push({
      kind,
      text: tryIt ? item[1].slice(0, tryIt.index) : item[1],
      tryIt: tryIt?.[1],
    });
  }
  return releases;
}

export const CHANGELOG: Release[] = parseChangelog(raw);

const UZ = new Map(parseChangelog(rawUz).map((r) => [r.version, r.changes]));

/** A release's changes in the current language; English when untranslated. */
export const changesOf = (r: Release): Change[] =>
  (isUz() && UZ.get(r.version)) || r.changes;

export type Segment =
  | { type: "text" | "bold" | "code"; value: string }
  | { type: "keys"; value: string[] };

const SHORTCUT = /^(Ctrl|Cmd|Shift|Alt|Option)\+\S/;

/** Splits a change's text into plain, bold, code and shortcut pieces. */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last)
      out.push({ type: "text", value: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ type: "bold", value: m[1] });
    else if (SHORTCUT.test(m[2]))
      out.push({ type: "keys", value: m[2].split(/\+(?=.)/) });
    else out.push({ type: "code", value: m[2] });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

/** One line per change without markup, for toasts. */
export const plain = (text: string) =>
  segments(text)
    .map((s) => (s.type === "keys" ? s.value.join("+") : s.value))
    .join("");
