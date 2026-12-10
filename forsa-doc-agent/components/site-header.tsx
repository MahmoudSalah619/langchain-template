"use client";

import Image from "next/image";
import type { ReplyLanguage } from "@/lib/agent/identity";

const SITE = "https://www.forsaegypt.com";

type Props = {
  lang: ReplyLanguage;
  onLangChange: (lang: ReplyLanguage) => void;
  onNewChat: () => void;
  newChatLabel: string;
  canStartNew: boolean;
};

/** The top bar, styled like forsaegypt.com's: white, the Forsa logo, the language buttons and New chat. */
export function SiteHeader({ lang, onLangChange, onNewChat, newChatLabel, canStartNew }: Props) {
  return (
    <header className="relative z-50 w-full shrink-0 bg-white shadow-md">
      <div className="flex items-center justify-between gap-3 px-5 py-4 md:px-10 lg:px-20">
        <a href={`${SITE}/${lang}`} target="_blank" rel="noopener noreferrer" className="flex items-center" aria-label="Forsa">
          <Image src="/forsa-logo.webp" alt="Forsa" width={165} height={62} priority unoptimized className="h-[38px] w-auto sm:h-[45px]" />
        </a>

        <div className="flex items-center gap-2 sm:gap-3">
          <div role="group" aria-label="Language" className="flex overflow-hidden rounded border border-gray-300 text-sm font-semibold">
            {(["en", "ar"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onLangChange(l)}
                aria-pressed={lang === l}
                lang={l}
                className={`px-3 py-1.5 transition-colors ${lang === l ? "bg-brand text-white" : "text-ink hover:bg-brand-soft"}`}
              >
                {l === "en" ? "EN" : "عربي"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onNewChat}
            disabled={!canStartNew}
            className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-default disabled:opacity-50 disabled:hover:bg-brand"
          >
            {newChatLabel}
          </button>
        </div>
      </div>
    </header>
  );
}
