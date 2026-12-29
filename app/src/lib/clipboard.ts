import { isTauri } from "@tauri-apps/api/core";
import { readText } from "@tauri-apps/plugin-clipboard-manager";

/**
 * Text on the clipboard, or "" when there is none. Goes through the backend:
 * web views ask the user each time a page reads the clipboard.
 */
export async function readClipboard(): Promise<string> {
  try {
    return await (isTauri() ? readText() : navigator.clipboard.readText());
  } catch {
    return "";
  }
}
