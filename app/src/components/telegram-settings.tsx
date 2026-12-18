import { useEffect, useState } from "react";
import { Check, Copy, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Toggle } from "@/components/ui/toggle";
import { type TelegramNotify, useTelegram } from "@/lib/telegram";

const NOTIFY_OPTIONS: { value: TelegramNotify; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "failures", label: "Failures" },
  { value: "all", label: "All" },
];

/** Settings section: approve agents' requests from the phone. */
export function TelegramSettings() {
  const status = useTelegram((s) => s.status);
  const init = useTelegram((s) => s.init);
  useEffect(() => init(), [init]);

  if (!status) return null;
  return (
    <section className="space-y-2 border-t pt-4">
      <div className="px-1">
        <span className="block text-[13px] font-medium">
          Approve from your phone (Telegram)
        </span>
        <span className="block text-xs text-muted-foreground">
          Approval requests also go to your own Telegram bot, with Approve and
          Deny buttons, and each approved command&apos;s result follows. Send
          /help to the bot for history, failures, daily numbers and the kill
          switch. Commands and their output pass through Telegram&apos;s
          servers.
        </span>
      </div>
      {!status.bot ? (
        <ConnectBot />
      ) : !status.linked ? (
        <Pairing bot={status.bot} code={status.pairingCode} />
      ) : (
        <>
          <Linked
            bot={status.bot}
            user={status.user}
            enabled={status.enabled}
          />
          <NotifyMode value={status.notify} />
        </>
      )}
    </section>
  );
}

function ConnectBot() {
  const connect = useTelegram((s) => s.connect);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-2 px-1">
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-muted-foreground">
        <li>
          In Telegram, open <b>@BotFather</b>, send <code>/newbot</code> and
          pick a name.
        </li>
        <li>Paste the token it gives you here.</li>
      </ol>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          connect(token)
            .then(() => setToken(""))
            .catch((err: unknown) => toast.error(String(err)))
            .finally(() => setBusy(false));
        }}
      >
        <Input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="123456789:AA…"
          className="font-mono"
        />
        <Button type="submit" disabled={busy || !token.trim()}>
          Connect
        </Button>
      </form>
    </div>
  );
}

function Pairing({ bot, code }: { bot: string; code: string | null }) {
  const disconnect = useTelegram((s) => s.disconnect);
  const [copied, setCopied] = useState(false);
  const message = code ? `/start ${code}` : "";
  return (
    <div className="space-y-2 px-1">
      <p className="text-xs text-muted-foreground">
        Open <b>@{bot}</b> in Telegram and send this message. The code works for
        10 minutes.
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 rounded-md border bg-muted/40 px-3 py-1.5 font-mono text-[15px] tracking-wider">
          {message}
        </code>
        <Button
          size="icon"
          variant="outline"
          aria-label="Copy"
          onClick={() =>
            void navigator.clipboard.writeText(message).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              () => toast.error("Could not copy"),
            )
          }
        >
          {copied ? <Check className="text-success" /> : <Copy />}
        </Button>
      </div>
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          void disconnect().catch((err: unknown) => toast.error(String(err)))
        }
      >
        Use another bot
      </Button>
    </div>
  );
}

function Linked({
  bot,
  user,
  enabled,
}: {
  bot: string;
  user: string | null;
  enabled: boolean;
}) {
  const { disconnect, test, setEnabled } = useTelegram();
  return (
    <div className="space-y-1">
      <Toggle
        checked={enabled}
        onChange={(on) =>
          void setEnabled(on).catch((err: unknown) => toast.error(String(err)))
        }
        label="Send approval requests to Telegram"
        hint={`Termly always asks in its window too. You can also send /on or /off to @${bot}.`}
      />
      <LinkedActions
        bot={bot}
        user={user}
        disconnect={disconnect}
        test={test}
      />
    </div>
  );
}

function NotifyMode({ value }: { value: TelegramNotify }) {
  const setNotify = useTelegram((s) => s.setNotify);
  return (
    <div className="space-y-1.5 px-1">
      <span className="block text-xs text-muted-foreground">
        Also message me about commands that ran without asking:
      </span>
      <Segmented
        value={value}
        options={NOTIFY_OPTIONS}
        onChange={(notify) =>
          void setNotify(notify).catch((err: unknown) =>
            toast.error(String(err)),
          )
        }
      />
    </div>
  );
}

function LinkedActions({
  bot,
  user,
  disconnect,
  test,
}: {
  bot: string;
  user: string | null;
  disconnect: () => Promise<void>;
  test: () => Promise<void>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-1">
      <span className="flex-1 text-xs">
        <Check className="mr-1 inline size-3.5 text-success" />
        Linked to {user ?? "your chat"} through <b>@{bot}</b>
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          void test().then(
            () => toast.success("Sent. Check Telegram."),
            (err: unknown) => toast.error(String(err)),
          )
        }
      >
        <Send />
        Send a test
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          void disconnect().catch((err: unknown) => toast.error(String(err)))
        }
      >
        Disconnect
      </Button>
    </div>
  );
}
