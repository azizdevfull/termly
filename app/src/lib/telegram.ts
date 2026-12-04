import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";

export interface TelegramStatus {
  /** The bot's @username once a token is connected. */
  bot: string | null;
  /** Who linked their chat. */
  user: string | null;
  linked: boolean;
  /** While not linked: the code to send to the bot. */
  pairingCode: string | null;
}

interface TelegramStore {
  status: TelegramStatus | null;
  init: () => () => void;
  refresh: () => Promise<void>;
  connect: (token: string) => Promise<void>;
  disconnect: () => Promise<void>;
  test: () => Promise<void>;
}

export const useTelegram = create<TelegramStore>((set, get) => ({
  status: null,

  init: () => {
    if (!isTauri()) return () => {};
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<TelegramStatus>("telegram://status", (e) =>
      set({ status: e.payload }),
    ).then((u) => (disposed ? u() : (unlisten = u)));
    void get()
      .refresh()
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  },

  refresh: async () => {
    set({ status: await invoke<TelegramStatus>("telegram_status") });
  },

  connect: async (token) => {
    set({
      status: await invoke<TelegramStatus>("telegram_connect", { token }),
    });
  },

  disconnect: async () => {
    set({ status: await invoke<TelegramStatus>("telegram_disconnect") });
  },

  test: async () => {
    await invoke("telegram_test");
  },
}));
