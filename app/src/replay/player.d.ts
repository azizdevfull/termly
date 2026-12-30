import type { FileChange } from "@/lib/mcp";

export interface ReplayStep {
  host: string;
  tool: string;
  time: string;
  command: string;
  reason: string | null;
  /** The user was asked, and `decision` says what they answered. */
  asked: boolean;
  decision: string;
  state: "ok" | "problem" | "denied";
  status: string;
  ms: number | null;
  output: string | null;
  error: string | null;
  change: FileChange | null;
}

export interface ReplayData {
  title: string;
  subtitle: string;
  steps: ReplayStep[];
  labels: Record<
    | "play"
    | "pause"
    | "next"
    | "previous"
    | "position"
    | "speed"
    | "waiting"
    | "created"
    | "unknown",
    string
  >;
  link?: { text: string; url: string };
}

export function diffLines(before: string, after: string): [string, string][];
export function timeline(steps: ReplayStep[]): {
  start: number;
  typed: number;
  answered: number;
  shown: number;
  end: number;
}[];
export function mountReplay(
  host: HTMLElement,
  data: ReplayData,
  css: string,
): () => void;
