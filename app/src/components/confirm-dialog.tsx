import { create } from "zustand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { tr } from "@/lib/i18n";

interface Ask {
  title: string;
  description: string;
  confirm: string;
  resolve: (ok: boolean) => void;
}

const useConfirm = create<{ ask: Ask | null }>(() => ({ ask: null }));

/** Asks for a destructive confirmation; resolves true when confirmed. */
export function confirmDestructive(
  opts: Omit<Ask, "resolve">,
): Promise<boolean> {
  return new Promise((resolve) =>
    useConfirm.setState({ ask: { ...opts, resolve } }),
  );
}

export function ConfirmDialog() {
  const ask = useConfirm((s) => s.ask);
  const finish = (ok: boolean) => {
    ask?.resolve(ok);
    useConfirm.setState({ ask: null });
  };
  return (
    <Dialog open={!!ask} onOpenChange={(o) => !o && finish(false)}>
      <DialogContent className="max-w-sm" hideClose>
        <DialogHeader>
          <DialogTitle>{ask?.title}</DialogTitle>
          <DialogDescription>{ask?.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => finish(false)}>
            {tr("Cancel")}
          </Button>
          <Button variant="destructive" size="sm" onClick={() => finish(true)}>
            {ask?.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
