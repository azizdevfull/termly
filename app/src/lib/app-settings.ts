import { invoke, isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";

export interface AppSettings {
  /** Closing the window keeps Termly running in the tray. */
  runInBackground: boolean;
  /** Touch ID / Windows Hello before a saved password is used. */
  requireUnlock: boolean;
}

interface AppSettingsStore {
  settings: AppSettings | null;
  load: () => Promise<void>;
  set: (patch: Partial<AppSettings>) => Promise<void>;
}

export const useAppSettings = create<AppSettingsStore>((set, get) => ({
  settings: null,

  load: async () => {
    if (!isTauri()) return;
    set({ settings: await invoke<AppSettings>("app_settings_get") });
  },

  set: async (patch) => {
    const current = get().settings;
    if (!current) return;
    const settings = await invoke<AppSettings>("app_settings_set", {
      settings: { ...current, ...patch },
    });
    set({ settings });
  },
}));

/** What the OS calls its "confirm it's you" prompt; null where Termly has none. */
export const UNLOCK_METHOD: string | null = /Mac/.test(navigator.userAgent)
  ? "Touch ID"
  : /Windows/.test(navigator.userAgent)
    ? "Windows Hello"
    : null;
