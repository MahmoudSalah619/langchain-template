"use client";

import { AGENT } from "@/lib/agent/identity";
import { STRINGS, type Lang } from "@/lib/i18n";
import { setLang, setTheme, useLang, useTheme } from "./prefs";

const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "EN" },
  { id: "ar", label: "عربي" },
];

/** The navbar: the agent's name, the EN / عربي switch, the light / dark button and New chat. */
export function SiteHeader({ onNewChat, canStartNew }: { onNewChat: () => void; canStartNew: boolean }) {
  const lang = useLang();
  const theme = useTheme();
  const s = STRINGS[lang];
  const themeLabel = theme === "dark" ? s.toLight : s.toDark;

  return (
    <header className="relative z-10 shrink-0 border-b border-line bg-card/80 shadow-soft backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3">
        <span
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-foreground/70 font-semibold text-white shadow-soft"
          aria-hidden
        >
          {AGENT.name[0]}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold leading-tight">{AGENT.name}</h1>
          <p className="truncate text-xs text-muted">{AGENT.owner}</p>
        </div>

        <button
          type="button"
          onClick={onNewChat}
          disabled={!canStartNew}
          className="btn hidden rounded-full border border-line bg-card px-3.5 py-1.5 text-xs font-medium disabled:opacity-40 sm:inline-flex"
        >
          {s.newChat}
        </button>

        <div role="group" aria-label={s.language} className="flex rounded-full border border-line bg-surface p-0.5 text-xs font-semibold">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              lang={l.id}
              aria-pressed={lang === l.id}
              onClick={() => setLang(l.id)}
              className={`btn rounded-full px-3 py-1 ${lang === l.id ? "bg-accent text-white shadow-soft" : "text-muted hover:text-foreground"}`}
            >
              {l.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={themeLabel}
          title={themeLabel}
          className="btn h-9 w-9 shrink-0 rounded-full border border-line bg-card text-foreground"
        >
          <svg className="icon-sun" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
          <svg className="icon-moon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
          </svg>
        </button>
      </div>
    </header>
  );
}
