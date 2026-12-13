"use client";

import { useEffect, useRef, useState } from "react";
import { AGENT } from "@/lib/agent/identity";
import { CHAT_LIMITS } from "@/lib/agent/limits";
import { STRINGS } from "@/lib/i18n";
import { SiteHeader } from "../site-header";
import { useLang } from "../prefs";
import { MessageText } from "./message-text";
import { stripFakeReceipts, useChat } from "./use-chat";

/** The full-page chat. To embed the agent in another app instead, reuse useChat() with your own layout. */
export function Chat() {
  const [input, setInput] = useState("");
  const lang = useLang();
  const t = STRINGS[lang];
  const { messages, status, busy, send, stop, reset, turnsLeft } = useChat();
  const limitReached = turnsLeft === 0;
  // Shown once the reply has finished, so it never interrupts a streaming answer.
  const showLimitNotice = !busy && messages.length > 0 && turnsLeft <= CHAT_LIMITS.warnWhenTurnsLeft;
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => inputRef.current?.focus(), []);

  const submit = (text = input) => {
    if (!text.trim() || busy || limitReached) return;
    send(text);
    setInput("");
  };

  return (
    <div className="flex h-dvh flex-col">
      <SiteHeader onNewChat={reset} canStartNew={messages.length > 0} />

      <section aria-label={t.chatWith(AGENT.name)} className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
        <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-6 text-sm" aria-live="polite">
          {messages.length === 0 ? (
            <div className="rise pt-8">
              <p className="text-xl font-semibold leading-snug">{lang === "ar" ? AGENT.greetingAr : AGENT.greeting}</p>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {(lang === "ar" ? AGENT.suggestionsAr : AGENT.suggestions).map((sug) => (
                  <button
                    key={sug}
                    onClick={() => submit(sug)}
                    className="btn justify-start rounded-2xl border border-line bg-card px-4 py-3 text-start shadow-soft hover:border-accent"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="rise ms-auto w-fit max-w-[85%] rounded-2xl rounded-ee-md bg-foreground px-4 py-2.5 text-background shadow-soft">
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                </div>
              ) : m.content ? (
                <div
                  key={m.id}
                  className={`rise me-auto max-w-[85%] rounded-2xl rounded-es-md border px-4 py-2.5 shadow-soft ${
                    m.error ? "border-red-500/30 bg-red-500/10 text-red-600" : "border-line bg-card"
                  }`}
                >
                  <MessageText text={stripFakeReceipts(m.content)} />
                  {m.receipts?.length ? (
                    <ul className="mt-2 space-y-1 border-t border-line pt-2">
                      {m.receipts.map((r, i) => (
                        <li key={i} className="flex items-center gap-1.5 text-xs text-emerald-600">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
                            <path d="m5 12 5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          {r}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null,
            )
          )}
          {status && (
            <p className="flex items-center gap-2 text-xs text-muted">
              <span className="flex gap-1" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent" style={{ animationDelay: `${i * 120}ms` }} />
                ))}
              </span>
              {status}
            </p>
          )}
          {showLimitNotice && (
            <div role="status" className="rounded-2xl border border-line bg-card px-4 py-3 text-xs text-muted shadow-soft">
              <p>{limitReached ? t.limitReached : t.limitNear(turnsLeft)}</p>
              <button
                onClick={() => {
                  reset();
                  inputRef.current?.focus();
                }}
                className="btn mt-2 rounded-full border border-line bg-card px-3.5 py-1 font-medium text-foreground hover:border-accent"
              >
                {t.startNewChat}
              </button>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-end gap-2 px-3 pb-4 pt-2"
        >
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            maxLength={CHAT_LIMITS.maxMessageChars}
            disabled={limitReached}
            placeholder={limitReached ? t.placeholderLimit : t.placeholder(AGENT.name)}
            aria-label={t.messageLabel}
            className="input max-h-40 min-h-[48px] flex-1 resize-none py-3 disabled:cursor-not-allowed disabled:opacity-60"
          />
          {busy ? (
            <button type="button" onClick={stop} aria-label={t.stop} className="btn h-12 w-12 shrink-0 rounded-full border border-line bg-card shadow-soft">
              <span className="h-3 w-3 rounded-sm bg-foreground" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || limitReached}
              aria-label={t.send}
              className="btn h-12 w-12 shrink-0 rounded-full bg-accent text-white shadow-soft disabled:opacity-40"
            >
              <svg className="rtl:-scale-x-100" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
