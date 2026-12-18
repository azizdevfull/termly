import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";

/** Which commands that ran without asking get a message. */
export type TelegramNotify = "off" | "failures" | "all";

export interface TelegramStatus {
  /** The bot's @username once a token is connected. */
  bot: string | null;
  /** Who linked their chat. */
  user: string | null;
  linked: boolean;
  /** Approval requests are sent to the linked chat. Termly asks in its window either way. */
  enabled: boolean;
  /** While not linked: the code to send to the bot. */
  pairingCode: string | null;
  notify: TelegramNotify;
}

interface TelegramStore {
  status: TelegramStatus | null;
  init: () => () => void;
  refresh: () => Promise<void>;
  connect: (token: string) => Promise<void>;
  disconnect: () => Promise<void>;
  test: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  setNotify: (notify: TelegramNotify) => Promise<void>;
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

  setEnabled: async (enabled) => {
    set({
      status: await invoke<TelegramStatus>("telegram_set_enabled", { enabled }),
    });
  },

  setNotify: async (notify) => {
    set({
      status: await invoke<TelegramStatus>("telegram_set_notify", { notify }),
    });
  },
}));
