"use client";

import { useSyncExternalStore } from "react";
import type { Lang } from "@/lib/i18n";

/**
 * The page's theme and language live on <html> (data-theme, lang and dir), so the pre-paint script in layout.tsx,
 * the navbar buttons and the agent's set_theme tool all change the same thing. These hooks re-render on any change.
 */
export type Theme = "light" | "dark";

const root = () => document.documentElement;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(root(), { attributes: true, attributeFilter: ["data-theme", "lang"] });
  const media = matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onChange);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", onChange);
  };
}

export const readLang = (): Lang => (root().lang === "ar" ? "ar" : "en");

const readTheme = (): Theme => {
  const chosen = root().dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

export const useLang = () => useSyncExternalStore(subscribe, readLang, () => "en" as Lang);
export const useTheme = () => useSyncExternalStore(subscribe, readTheme, () => "light" as Theme);

export function setLang(lang: Lang) {
  root().lang = lang;
  root().dir = lang === "ar" ? "rtl" : "ltr";
  try {
    localStorage.setItem("lang", lang);
  } catch {}
}

export function setTheme(theme: Theme) {
  root().dataset.theme = theme;
  try {
    localStorage.setItem("theme", theme);
  } catch {}
}
