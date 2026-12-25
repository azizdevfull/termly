import { Fragment, createElement, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";
import { uz } from "@/locales/uz";
import { uzErrors } from "@/locales/uz-errors";

export type Lang = "en" | "uz";

/** Every translatable text; the English text itself is the key. */
export type TextKey = keyof typeof uz;

type Vars = Record<string, string | number>;

export const LANGUAGES: { value: Lang; label: string }[] = [
  { value: "en", label: "English" },
  { value: "uz", label: "Oʻzbekcha" },
];

const KEY = "termly.language";

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "uz") return saved;
  } catch {
    // Storage can be unavailable; fall back to the system language.
  }
  return navigator.language.toLowerCase().startsWith("uz") ? "uz" : "en";
}

/**
 * The app subscribes to this at its root, so a change re-renders every
 * component and `tr` can be a plain function.
 */
export const useLang = create<{ lang: Lang }>(() => ({ lang: initialLang() }));

export const isUz = () => useLang.getState().lang === "uz";

/** Tells the document and the backend (tray, notifications, bot). */
export async function syncLang(): Promise<void> {
  const { lang } = useLang.getState();
  document.documentElement.lang = lang;
  if (isTauri()) await invoke("app_set_language", { language: lang });
}

export async function setLang(lang: Lang): Promise<void> {
  useLang.setState({ lang });
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // Not persisting the language is harmless.
  }
  await syncLang();
}

const lookup = (key: TextKey): string => (isUz() ? uz[key] : key);

/** The text in the current language, with `{name}` replaced from `vars`. */
export function tr(key: TextKey, vars?: Vars): string {
  const text = lookup(key);
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (all, name: string) =>
    name in vars ? String(vars[name]) : all,
  );
}

/** Like `tr`, for texts with elements inside. */
export function trRich(
  key: TextKey,
  parts: Record<string, ReactNode>,
): ReactNode {
  return lookup(key)
    .split(/\{(\w+)\}/)
    .map((piece, i) =>
      createElement(Fragment, { key: i }, i % 2 ? parts[piece] : piece),
    );
}

/** Translates a value from the backend when it is known, else returns it. */
export const trKnown = (text: string): string =>
  text in uz ? tr(text as TextKey) : text;

/**
 * For `toLocaleString`: the system's own format in English. Browsers lack
 * Uzbek month names (they show "M12"), so Uzbek dates are all digits, in the
 * same order and with the same dots as Russian ones: 25.12.2026.
 */
export const dateLocale = (): string | undefined =>
  isUz() ? "ru-RU" : undefined;

/** Day and month for `toLocaleString`, to go with `dateLocale`. */
export const dayMonth = (): Intl.DateTimeFormatOptions =>
  isUz()
    ? { month: "2-digit", day: "2-digit" }
    : { month: "short", day: "numeric" };

/** Lower case with all apostrophes alike, so `o'chirish` finds `oʻchirish`. */
export const fold = (text: string): string =>
  text.toLowerCase().replace(/[ʻʼ‘’`]/g, "'");

// ---- Backend messages ------------------------------------------------------
// The backend answers in English: agents read the same messages, and the app
// itself recognises some of them. They are translated only when shown.

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const errorPatterns = uzErrors.map(([en, text]) => ({
  re: new RegExp(
    `^${en
      .split(/\{\d\}/)
      .map(escapeRe)
      .join("([\\s\\S]*?)")}$`,
  ),
  text,
}));

function translateError(message: string): string {
  for (const { re, text } of errorPatterns) {
    const m = re.exec(message);
    if (m)
      return text.replace(/\{(\d)\}/g, (_, n: string) =>
        translateError(m[Number(n) + 1] ?? ""),
      );
  }
  return message;
}

/** An error or backend message for display, translated when it is known. */
export function trError(e: unknown): string {
  const message = (e instanceof Error ? e.message : String(e)).replace(
    /^Error: /,
    "",
  );
  return isUz() ? translateError(message) : message;
}
