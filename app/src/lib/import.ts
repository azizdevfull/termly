import { toast } from "sonner";
import { useHosts } from "@/lib/hosts";
import { tr, trError } from "@/lib/i18n";

/** Imports ~/.ssh/config and reports the outcome as a toast. */
export async function importSshConfig() {
  try {
    const r = await useHosts.getState().importSshConfig();
    const notes = [
      r.existing.length &&
        tr("{n} already in the list", { n: r.existing.length }),
      r.invalid.length && tr("{n} could not be read", { n: r.invalid.length }),
    ].filter(Boolean);
    const description = [
      notes.join(", "),
      ...r.invalid.slice(0, 3).map(trError),
    ]
      .filter(Boolean)
      .join("\n");
    if (r.added)
      toast.success(tr("Imported {n} host(s)", { n: r.added }), {
        description,
      });
    else toast(tr("No new hosts in {path}", { path: r.path }), { description });
  } catch (e) {
    toast.error(tr("Import failed"), { description: trError(e) });
  }
}
