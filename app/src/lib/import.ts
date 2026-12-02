import { toast } from "sonner";
import { useHosts } from "@/lib/hosts";

/** Imports ~/.ssh/config and reports the outcome as a toast. */
export async function importSshConfig() {
  try {
    const r = await useHosts.getState().importSshConfig();
    const notes = [
      r.existing.length && `${r.existing.length} already in the list`,
      r.invalid.length && `${r.invalid.length} could not be read`,
    ].filter(Boolean);
    const description = [notes.join(", "), ...r.invalid.slice(0, 3)]
      .filter(Boolean)
      .join("\n");
    if (r.added) toast.success(`Imported ${r.added} host(s)`, { description });
    else toast(`No new hosts in ${r.path}`, { description });
  } catch (e) {
    toast.error("Import failed", { description: String(e) });
  }
}
