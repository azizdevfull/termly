import { useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Clapperboard, FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { create } from "zustand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHosts } from "@/lib/hosts";
import type { Activity } from "@/lib/mcp";
import {
  anonymize,
  replayData,
  replayName,
  replayPage,
  sessionsOf,
  stepCount,
  withoutOutput,
  type Session,
} from "@/lib/replay";
import { mountReplay } from "@/replay/player.js";
import css from "@/replay/player.css?raw";
import { dateLocale, tr, trError, useLang } from "@/lib/i18n";

const useReplay = create<{ open: boolean }>(() => ({ open: false }));

export const openReplay = () => useReplay.setState({ open: true });

function Player({ session }: { session: Session }) {
  const box = useRef<HTMLDivElement>(null);
  const lang = useLang((s) => s.lang);
  useEffect(() => {
    if (!box.current) return;
    return mountReplay(box.current, replayData(session), css);
  }, [session, lang]);
  return (
    <div
      ref={box}
      className="h-[60vh] min-h-0 overflow-hidden rounded-lg border"
    />
  );
}

function Check({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[13px]">
      <input
        type="checkbox"
        className="size-3.5 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

const sessionLabel = (s: Session) =>
  [
    new Date(s.entries[0].ts).toLocaleString(dateLocale(), {
      dateStyle: "short",
      timeStyle: "short",
    }),
    s.agent,
    s.hosts.join(", "),
    stepCount(s.entries.length),
  ].join(" · ");

function Replays() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [hideNames, setHideNames] = useState(true);
  const [hideOutput, setHideOutput] = useState(false);
  const [busy, setBusy] = useState(false);
  const hosts = useHosts((s) => s.hosts);

  useEffect(() => {
    let gone = false;
    const load = isTauri()
      ? invoke<Activity[]>("replay_entries")
      : Promise.resolve([]);
    load
      .then((log) => !gone && setSessions(sessionsOf(log)))
      .catch((e: unknown) => !gone && setError(trError(e)));
    return () => {
      gone = true;
    };
  }, []);

  const picked = sessions?.find((s) => s.id === chosen) ?? sessions?.[0];
  const shown = useMemo(() => {
    if (!picked) return null;
    const named = hideNames ? anonymize(picked, hosts) : picked;
    return hideOutput ? withoutOutput(named) : named;
  }, [picked, hosts, hideNames, hideOutput]);

  const save = async () => {
    if (!shown) return;
    setBusy(true);
    try {
      const path = await invoke<string>("replay_save", {
        name: replayName(shown),
        html: replayPage(shown, useLang.getState().lang),
      });
      toast.success(tr("Replay saved"), { description: path });
    } catch (e) {
      toast.error(tr("Could not save the replay"), { description: trError(e) });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p className="p-5 text-destructive">{error}</p>;
  if (!sessions)
    return (
      <p className="flex items-center gap-2 p-5 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {tr("Reading the history…")}
      </p>
    );
  if (!picked || !shown)
    return (
      <p className="p-8 text-center text-[13px] text-muted-foreground">
        {tr("No agent activity yet.")}
      </p>
    );
  return (
    <div className="min-h-0 space-y-3 overflow-y-auto px-5 pb-5">
      <Select value={picked.id} onValueChange={setChosen}>
        <SelectTrigger aria-label={tr("Session")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {sessions.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {sessionLabel(s)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Player session={shown} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Check
          checked={hideNames}
          onChange={setHideNames}
          label={tr("Hide server names and IP addresses")}
        />
        <Check
          checked={hideOutput}
          onChange={setHideOutput}
          label={tr("Hide output and file contents")}
        />
        <Button
          size="sm"
          className="ml-auto"
          disabled={busy}
          onClick={() => void save()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <FileDown />}
          {tr("Save as a web page")}
        </Button>
      </div>
      <p className="text-[11.5px] text-muted-foreground">
        {tr(
          "The page contains exactly what plays here. Watch it to the end before you share it: domains, paths and secrets in an unknown format are not hidden.",
        )}
      </p>
    </div>
  );
}

/** Plays back what agents did and saves it as a page to share. */
export function ReplayDialog() {
  const open = useReplay((s) => s.open);
  return (
    <Dialog open={open} onOpenChange={(o) => useReplay.setState({ open: o })}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clapperboard className="size-4.5 text-primary" />
            {tr("Replay AI sessions")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Watch again what an agent did, why, and what you approved. The pace is shortened.",
            )}
          </DialogDescription>
        </DialogHeader>
        {open && <Replays />}
      </DialogContent>
    </Dialog>
  );
}
